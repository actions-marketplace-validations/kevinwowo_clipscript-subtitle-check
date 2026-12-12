import { appendFileSync, lstatSync, readFileSync, realpathSync, readdirSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { review } from './lib/captions.mjs';

const env = process.env;
const messages = {
  empty: 'Missing caption text',
  out_of_order: 'Start time precedes the previous start',
  invalid_duration: 'End must follow start',
  overlap: 'Overlaps an earlier cue',
  fast: 'Above the reading speed threshold',
};
function bool(key, fallback) {
  const value = (env['INPUT_' + key] || String(fallback)).trim().toLowerCase();
  if (value !== 'true' && value !== 'false') throw Error(key + ' expects true or false.');
  return value === 'true';
}

// Never interpolate repository contents into shell commands. Use only inert, bounded labels in logs.
const label = s => s.replace(/[^a-z0-9._/ -]/gi, '_').slice(0, 180);
function run() {
  const max = Number(env['INPUT_MAX-CPS'] || '20');
  if (!Number.isInteger(max) || max < 1 || max > 100) throw Error('max-cps expects a whole number between 1 and 100.');
  const strict = bool('STRICT', true);
  const showLink = bool('SHOW-LINK', false);
  const root = realpathSync(env.GITHUB_WORKSPACE || process.cwd());
  const dir = env.INPUT_DIRECTORY || 'captions';
  if (isAbsolute(dir)) throw Error('Use a relative directory inside the checkout.');
  const folder = resolve(root,dir), rel = relative(root,folder);
  if (rel === '..' || rel.startsWith('..' + sep) || isAbsolute(rel)) throw Error('Choose a directory inside the checkout.');
  // Check every parent before entering it. Children that are symbolic links are skipped.
  let parent = root;
  for (const piece of rel.split(sep).filter(Boolean)) {
    parent = join(parent,piece);
    if (!lstatSync(parent).isDirectory()) throw Error('Choose a directory without symbolic links.');
  }
  const counts = { files:0, cues:0, issues:0, invalid:0 };
  const flags = [];
  let visited = 0;
  function add(name,detail) {
    if (flags.length < 30) flags.push([name,detail]);
  }
  function scan(path,depth) {
    if (depth > 32) throw Error('Choose a directory with at most 32 nested levels.');
    for (const item of readdirSync(path,{withFileTypes:true}).sort((a,b)=>a.name.localeCompare(b.name))) {
      if (++visited > 20000) throw Error('Choose a smaller directory with at most 20,000 entries.');
      if (item.isSymbolicLink() || item.name.startsWith('.') || item.name === 'node_modules') continue;
      const full = join(path,item.name);
      if (item.isDirectory()) { scan(full,depth+1); continue; }
      if (!item.isFile() || !/\.(srt|vtt)$/i.test(item.name)) continue;
      if (++counts.files > 250) throw Error('Check at most 250 subtitle files per step.');
      const file = label(relative(root,full).split(sep).join('/'));
      try {
        const stat = lstatSync(full);
        if (!stat.isFile() || stat.size > 1_000_000) throw Error();
        const content = new TextDecoder('utf-8',{fatal:true}).decode(readFileSync(full));
        const result = review(content,max);
        counts.cues += result.count;
        counts.issues += result.issueCount;
        console.log('File '+file+' | '+result.count+' cues | '+result.issueCount+' flags');
        for (const problem of result.issues.slice(0,20)) {
          const text = 'Cue '+problem.index+' at '+problem.at+' – '+messages[problem.code];
          console.log('  '+text);
          add(file,text);
        }
      } catch {
        counts.invalid++;
        add(file,'Check file size, UTF-8 encoding and cue syntax');
        console.log('Invalid file '+file+' | Check file size, UTF-8 encoding and cue syntax.');
      }
    }
  }
  scan(folder,0);
  if (!counts.files) throw Error('No .srt or .vtt files found. Check the directory input and the checkout step.');
  const summary = 'Files '+counts.files+' · Cues '+counts.cues+' · Flags '+counts.issues+' · Invalid files '+counts.invalid;
  console.log(summary);
  if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT,
    Object.entries(counts).map(([key,value])=>key+'='+value+'\n').join(''));
  if (env.GITHUB_STEP_SUMMARY) {
    const rows = flags.map(([file,message])=>'| '+file+' | '+message+' |').join('\n');
    const table = flags.length ? '\n\n| File | Review |\n|---|---|\n'+rows+'\n\nShowing up to 30 flags and 20 per file.' : '';
    const link = showLink ? '\n\n[Create subtitles from a recording in ClipScript](https://clipscript.app/audio-to-text?utm_source=github_actions&utm_medium=developer&utm_campaign=caption_tools&utm_content=summary#generate)' : '';
    appendFileSync(env.GITHUB_STEP_SUMMARY,'### ClipScript Subtitle Check\n\n'+summary+
      '\n\nReading speed threshold of '+max+' characters per second.'+table+link+'\n');
  }
  return counts.invalid || (strict && counts.issues) ? 1 : 0;
}

try { process.exitCode = run(); }
catch (error) {
  console.error('ClipScript Subtitle Check | '+(error.code ? 'Check the directory and file access.' : error.message));
  process.exitCode = 2;
}
