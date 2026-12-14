// Run with Node 24 and AGENT_BROWSER_EXECUTABLE_PATH set to Chrome for Testing.
// Usage: node tests/popup.cjs /absolute/path/to/unpacked/build
// The popup runs as an extension document in a disposable browser. The playback
// fixture remains the active tab so real extension ports and controls are used.
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { resolve } = require('node:path');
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

async function main() {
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
  const problems = [];
  popup.events['Runtime.exceptionThrown'] = ({ exceptionDetails: e }) =>
    problems.push(e.exception?.description ?? e.text);
  popup.events['Log.entryAdded'] = ({ entry }) => {
    if (/preload/i.test(entry.text) || entry.level === 'error') problems.push(entry.text);
  };
  const connected = () => popup.evaluate('!!document.querySelector("button.play:enabled")');
  const disconnected = () => popup.evaluate('!!document.querySelector("button.play:disabled")');
  const click = selector => popup.evaluate(`document.querySelector("${selector}").click()`);
  await until('connected podcast controls', connected);
  assert.equal(await popup.evaluate('document.querySelectorAll(".trace canvas").length'), 1);
  await click('button.play');
  await until('pause', () => page.evaluate('document.querySelector("video").paused'));
  await click('button.play');
  await until('resume', playingFast);
  await click('#master');
  await until('disabled transport', disconnected);
  await until('native speed', () => page.evaluate('document.querySelector("video").playbackRate === 1'));
  await click('#master');
  await until('reactivated playback', playingFast);
  await until('reactivated transport', connected);
  await page.send('Page.reload');
  await until('disconnected after tab reload', disconnected);
  await click('button.settings');
  const options = await connect(await target('/options/index.html'));
  await until('saved channels page', () => options.evaluate('!!document.querySelector("#channels")'));
  assert.deepEqual(problems, []);
  console.log({ pauseResume: true, disableEnable: true, navigation: true, settings: true });
}

main().catch(error => { console.error(error); process.exitCode = 1; })
  .finally(() => browser('close'));
