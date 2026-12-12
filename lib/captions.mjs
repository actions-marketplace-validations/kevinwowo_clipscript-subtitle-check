// Times are integer milliseconds so repeated shifts never accumulate floating point error.
export function stamp(ms, separator='.') {
  const pad=(n,size=2)=>String(n).padStart(size,'0');
  return pad(Math.floor(ms/3600000))+':'+pad(Math.floor(ms/60000)%60)+':'+pad(Math.floor(ms/1000)%60)+separator+pad(ms%1000,3);
}
function millis(s) {
  const m=s.match(/^(?:(\d{2,4}):)?([0-5]\d):([0-5]\d)[.,](\d{3})$/);
  if (!m) throw Error('Invalid time. Use 00:00:01,000 or 00:01.000.');
  return ((Number(m[1]||0)*60+Number(m[2]))*60+Number(m[3]))*1000+Number(m[4]);
}
export function parse(text) {
  if (typeof text!=='string' || text.length>1000000 || text.includes('\0')) throw Error('Use UTF-8 SRT or WebVTT up to 1 million characters.');
  const blocks=text.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n').trim().split(/\n(?:[ \t]*\n)+/);
  const vtt=/^WEBVTT(?:[ \t\n]|$)/.test(blocks[0]);
  if (vtt) {
    if (blocks[0].includes('-->')) throw Error('Add an empty line after the WEBVTT header.');
    blocks.shift();
  }
  const cues=[];
  for (const b of blocks) {
    if (vtt && /^(?:NOTE|STYLE|REGION)(?:[ \t\n]|$)/.test(b)) continue;
    const lines=b.split('\n');
    if (!lines[0].includes('-->') && (vtt || /^\s*\d+\s*$/.test(lines[0]))) lines.shift();
    const timing=lines.shift()?.trim().match(/^(\S+)\s+-->\s+(\S+)(?:[ \t]+.*)?$/);
    const index=cues.length+1;
    if (!timing) throw Error('Check the time range and blank line at cue '+index+'.');
    const raw=lines.join('\n').trim();
    if (raw.includes('-->')) throw Error('Missing blank line or invalid arrow after cue '+index+'.');
    let start, end;
    try { start=millis(timing[1]); end=millis(timing[2]); } catch { throw Error('Check the timestamp at cue '+index+'. Use 00:00:01,000 or 00:01.000.'); }
    const plain=raw.replace(/<\/?(?:b|i|u|v|lang|ruby|rt|c|font)(?=[ .>])[^<>]*>|<[\d:.]+>/gi,'').trim();
    cues.push({index,start,end,text:plain});
    if (index>10000) throw Error('Use at most 10,000 cues at a time.');
  }
  if (!cues.length) throw Error('No captions found. Paste SRT or WebVTT with timestamps.');
  return {format:vtt?'vtt':'srt', cues};
}
export function review(input, maxCps=20) {
  const {cues,format}=parse(input);
  const issues=[];
  let last=-1, furthest=0;
  for(const cue of cues) {
    const {index,start,end,text}=cue;
    const issue=(code)=>issues.push({index,at:stamp(start),code});
    if (!text) issue('empty');
    if (start<last) issue('out_of_order');
    if (end<=start) issue('invalid_duration');
    else {
      if (start<furthest) issue('overlap');
      if (Array.from(text.replace(/\s+/g,' ')).length*1000>maxCps*(end-start)) issue('fast');
      furthest=Math.max(furthest,end);
    }
    last=start;
  }
  return {format,count:cues.length,endMs:furthest,issueCount:issues.length,issues};
}
