import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { review } from '../lib/captions.mjs';

const action = fileURLToPath(new URL('../index.mjs', import.meta.url));
const clean = 'WEBVTT\n\n00:01.000 --> 00:03.000\nMy private caption\n';
function fixture(t, files = {}) {
  const parent = mkdtempSync(join(tmpdir(), 'subtitle-check-'));
  t.after(() => rmSync(parent, { recursive: true, force: true }));
  const root = join(parent, 'workspace');
  mkdirSync(join(root, 'captions'), {recursive: true});
  for (const [name, body] of Object.entries(files)) {
    const f = join(root, 'captions', name);
    mkdirSync(dirname(f), {recursive: true});
    writeFileSync(f, body);
  }
  const exec = (options = {}) => {
    const out = join(parent, 'result'), sum = join(parent, 'summary');
    for (const path of [out, sum]) rmSync(path, {force:true});
    const env = { GITHUB_WORKSPACE: root, GITHUB_OUTPUT: out, GITHUB_STEP_SUMMARY: sum, ...options };
    const res = spawnSync(process.execPath, [action], {cwd:root, env, encoding:'utf8', timeout:10000});
    assert.ifError(res.error);
    const read = file => existsSync(file) ? readFileSync(file,'utf8') : '';
    return {status:res.status, log:res.stdout+res.stderr, out:read(out), summary:read(sum)};
  };
  return {root, parent, exec};
}

test('WebVTT identifiers, optional cue settings, tags, comments and CRLF', t => {
  const content = '\uFEFFWEBVTT\r\n\r\nNOTE private notes\r\n\r\nid\r\n00:00.000 --> 00:02.000 line:5%\r\n<i>My private caption</i>\r\n';
  const r = fixture(t, {'en/part.VTT':content, '.hidden/bad.srt':'ignore', 'other.md':'# Read me'}).exec();
  assert.equal(r.status, 0);
  assert.equal(r.out, 'files=1\ncues=1\nissues=0\ninvalid=0\n');
  assert.doesNotMatch(r.summary+r.log, /private|https?:/i);
});
test('reports the time of an overlap, including nested intervals', t => {
  const content='1\n00:00:00,000 --> 00:00:08,000\nMy private caption\n\n2\n00:00:01,000 --> 00:00:02,000\nB\n\n3\n00:00:06,000 --> 00:00:08,000\nC';
  const {exec}=fixture(t, {'test.srt':content});
  const r=exec();
  assert.equal(r.status, 1);
  assert.match(r.summary, /Cue 3 at 00:00:06.000/);
  assert.match(r.out,/issues=2/);
  assert.doesNotMatch(r.log+r.summary,/private caption/i);
  const warn=exec({INPUT_STRICT:'false','INPUT_SHOW-LINK':'true'});
  assert.equal(warn.status, 0);
  assert.match(warn.summary,/https:\/\/clipscript\.app\//);
});
test('empty, invalid duration, backwards starts and fast captions',()=>{
  const r=review('1\n00:00:03,000 --> 00:00:03,000\n\n2\n00:00:02,000 --> 00:00:03,000\n三二一',2);
  assert.deepEqual(r.issues.map(i=>i.code),['empty','invalid_duration','out_of_order','fast']);
});
test('invalid UTF-8, oversize and malformed cues still fail in warning mode',t=>{
  const r=fixture(t, {'a.srt':Buffer.from([0xff]), 'b.vtt':'bad', 'c.srt':'x'.repeat(1000001)}).exec({INPUT_STRICT:'false'});
  assert.equal(r.status,1);
  assert.match(r.out,/invalid=3/);
});
test('empty directory, invalid thresholds and booleans return setup errors',t=>{
  const {exec}=fixture(t);
  for (const args of [{},{'INPUT_MAX-CPS':'1.1'},{'INPUT_MAX-CPS':'101'},{'INPUT_MAX-CPS':'0'},{INPUT_STRICT:'no'},{'INPUT_SHOW-LINK':'1'}]) {
    assert.equal(exec(args).status,2);
  }
});
test('runner input uses the supplied speed threshold',t=>{
  const r=fixture(t,{'line.vtt':clean}).exec({'INPUT_MAX-CPS':'4'});
  assert.equal(r.status,1);assert.match(r.summary,/reading speed threshold/);
});
test('symlinks are not followed and the selected directory must stay in the workspace', t=>{
  const {root, parent, exec}=fixture(t, {'a.vtt':clean});
  const other=join(parent,'outside');
  mkdirSync(other);
  writeFileSync(join(other,'private.srt'),'skipped');
  symlinkSync(other,join(root,'captions','external'),'dir');
  symlinkSync(join(other,'private.srt'),join(root,'captions','link.srt'));
  assert.equal(exec().status,0);
  for (const dir of ['../outside',other,'captions/external','no-such']) assert.equal(exec({INPUT_DIRECTORY:dir}).status,2);
});
test('file names cannot emit workflow commands or Markdown links', t=>{
  const r=fixture(t,{'x\n::warning::[test](javascript:x).srt':'invalid'}).exec();
  assert.equal(r.status,1);assert.doesNotMatch(r.summary+r.log,/::warning::|\[test\]|\(javascript:/);
});
test('the two demo files give the documented result', ()=>{
  const result=execFileSync(process.execPath,[action],{
    cwd:dirname(action),env:{INPUT_DIRECTORY:'examples',INPUT_STRICT:'false'},encoding:'utf8'
  });
  assert.match(result,/Files 2 · Cues 6 · Flags 1 · Invalid files 0/);
});
