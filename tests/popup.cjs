// Run with Node 24 and AGENT_BROWSER_EXECUTABLE_PATH set to Chrome for Testing.
// Usage: node tests/popup.cjs /absolute/path/to/unpacked/build
// The popup runs as an extension document in a disposable browser. The playback
// fixture remains the active tab so real extension ports and controls are used.
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { readFileSync, readdirSync } = require('node:fs');
const { resolve, join } = require('node:path');
const { setTimeout: wait } = require('node:timers/promises');

const build = resolve(process.argv[2]);
const site = 'https://www.youtube.com/robots.txt';
const session = 'jc-popup-qa-' + process.pid;
const browser = (...args) => execFileSync('agent-browser', ['--session', session, ...args], {
  env: { ...process.env, AGENT_BROWSER_ARGS: '--mute-audio,--autoplay-policy=no-user-gesture-required' },
  encoding: 'utf8',
}).trim();

async function until(label, probe) {
  const end = Date.now() + 15000;
  while (Date.now() < end) {
    const value = await probe();
    if (value) return value;
    await wait(50);
  }
  throw Error('Timed out after 15 seconds waiting for ' + label);
}

async function connect(target) {
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((ok, fail) => { socket.onopen = ok; socket.onerror = fail; });
  const pending = new Map(), events = {};
  let id = 0;
  socket.onmessage = ({ data }) => {
    const msg = JSON.parse(data);
    if (!msg.id) return events[msg.method]?.(msg.params);
    const { ok, fail } = pending.get(msg.id);
    pending.delete(msg.id);
    if (msg.error) fail(Error(msg.error.message));
    else ok(msg.result);
  };
  function send(method, params = {}) {
    return new Promise((ok, fail) => {
      pending.set(++id, { ok, fail });
      socket.send(JSON.stringify({ id, method, params }));
    });
  }
  async function evaluate(expression) {
    const { exceptionDetails, result } = await send('Runtime.evaluate', {
      expression, returnByValue: true, awaitPromise: true, userGesture: true,
    });
    if (exceptionDetails) throw Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  }
  return { send, evaluate, events };
}

async function playSilence() {
  const bytes = new Uint8Array(44 + 48000 * 2 * 10);
  const wav = new DataView(bytes.buffer);
  for (const [at, text] of [[0, 'RIFF'], [8, 'WAVEfmt '], [36, 'data']])
    bytes.set(new TextEncoder().encode(text), at);
  for (const [at, value] of [[4, bytes.length-8], [16, 16], [20, 65537], [24, 48000],
    [28, 96000], [32, 1048578], [40, bytes.length-44]]) wav.setUint32(at, value, true);
  const video = document.createElement('video');
  video.src = URL.createObjectURL(new Blob([bytes], { type: 'audio/wav' }));
  video.loop = true;
  document.body.append(video);
  await video.play();
}

function trackChart() {
  const timers = new Set();
  const start = window.setInterval, stop = window.clearInterval;
  window.setInterval = (...args) => {
    const id = start(...args);
    timers.add(id);
    return id;
  };
  window.clearInterval = id => { timers.delete(id); stop(id); };
  let mounts = 0;
  new MutationObserver(changes => {
    for (const change of changes) for (const node of change.addedNodes)
      if (node.nodeName === 'CANVAS' || node.querySelector?.('canvas')) mounts++;
  }).observe(document, { subtree: true, childList: true });
  window.chartStats = () => ({ mounts, intervals: timers.size, canvases: document.querySelectorAll('canvas').length });
}

async function main() {
  const dir = join(build, 'chunks');
  const chartFile = readdirSync(dir).find(file =>
    file.endsWith('.js') && readFileSync(join(dir, file), 'utf8').includes('prototype.streamTo='));
  assert(chartFile, 'Cannot identify the chart bundle to simulate a slow first load');
  browser('--extension', build, 'open', site);
  const host = new URL(browser('get', 'cdp-url')).host;
  const target = url => until(url, async () =>
    (await (await fetch('http://' + host + '/json/list')).json()).find(t => t.url.endsWith(url)));
  const page = await connect(await target(site));
  const worker = await connect(await target('/background/main.js'));
  await page.evaluate('(' + playSilence + ')()');
  const playingFast = () => page.evaluate('document.querySelector("video").playbackRate > 1.1');
  await until('pause acceleration', playingFast);
  await worker.evaluate('chrome.tabs.create({url:chrome.runtime.getURL("popup/popup.html"),active:false})');
  const popup = await connect(await target('/popup/popup.html'));
  await popup.send('Emulation.setFocusEmulationEnabled', { enabled: true });
  await popup.send('Page.enable');
  await popup.send('Runtime.enable');
  await popup.send('Log.enable');
  await popup.send('Page.addScriptToEvaluateOnNewDocument', { source: '(' + trackChart + ')()' });
  const problems = [];
  popup.events['Runtime.exceptionThrown'] = ({ exceptionDetails: e }) =>
    problems.push(e.exception?.description ?? e.text);
  popup.events['Log.entryAdded'] = ({ entry }) => {
    if (/preload/i.test(entry.text) || entry.level === 'error') problems.push(entry.text);
  };
  let requests = 0;
  popup.events['Fetch.requestPaused'] = async ({ requestId }) => {
    requests++;
    await wait(750);
    await popup.send('Fetch.continueRequest', { requestId });
  };
  await popup.send('Fetch.enable', { patterns: [{ urlPattern: '*/chunks/' + chartFile }] });
  await popup.send('Page.reload', { ignoreCache: true });
  await until('delayed chart loading', () => requests);
  const hasChart = () => popup.evaluate('!!document.querySelector("canvas")');
  const isPainted = () => popup.evaluate(
    'document.querySelector("canvas")?.getContext("2d").getImageData(0, 0, 1, 1).data[3] > 0'
  );
  await until('painted chart', isPainted);
  await wait(300);
  const started = await popup.evaluate('chartStats()');
  console.log({ requests, started, problems });
  assert.deepEqual(problems, []);
  assert.equal(requests, 1);
  assert.equal(started.mounts, 1);
  assert.equal(started.canvases, 1);
  const clickChart = () => popup.evaluate('document.querySelector("canvas").click()');
  await clickChart();
  await until('chart click to pause', () => page.evaluate('document.querySelector("video").paused'));
  await clickChart();
  await until('chart click to resume', playingFast);
  const toggle = () => popup.evaluate('document.querySelector("input[type=checkbox]").click()');
  await toggle();
  await until('disabled chart teardown', async () => !(await hasChart()));
  assert.equal((await popup.evaluate('chartStats()')).intervals, 0);
  await toggle();
  await until('reactivated playback', playingFast);
  await until('reactivated chart', isPainted);
  assert.equal((await popup.evaluate('chartStats()')).intervals, started.intervals);
  await page.send('Page.reload');
  await until('old chart teardown on tab reload', async () => !(await hasChart()));
  await wait(200);
  const stopped = await popup.evaluate('chartStats()');
  assert.equal(stopped.intervals, 0);
  assert.deepEqual(problems, []);
  console.log({ stopped, pauseResume: true, disableEnable: true, navigation: true });
}

main().catch(error => { console.error(error); process.exitCode = 1; })
  .finally(() => browser('close'));
