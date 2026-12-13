// Local, synthetic display checks. This script never submits a video or saves a result.
const fs = require('node:fs/promises');
const path = require('node:path');
const { connect } = require('../../../.expo/solo-floating-connection.cjs');
const base = process.env.PAWS_SCORE_QA_BASE || 'http://localhost:18942';
const games = ['longest-sit', 'trick-combo', 'spot-sprint', 'red-light-green-light'];
const verifiedPoints = { 'longest-sit': 100, 'trick-combo': 95, 'spot-sprint': 100, 'red-light-green-light': 92 };
const expectedRules = { 'longest-sit': '5 points per verified second', 'trick-combo': '100 points at 1.7s',
  'spot-sprint': 'all four paws inside', 'red-light-green-light': '5.4s earns 100' };
const report = { kind: 'synthetic display QA, not new model accuracy validation', base, startedAt: new Date().toISOString(), checks: [] };
const assert = (condition, message) => { if (!condition) throw new Error(message); };
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

async function main() {
  const target = await fetch('http://127.0.0.1:9337/json/new?about:blank', { method: 'PUT' }).then(r => r.json());
  process.env.PAWS_FLOAT_QA_TARGET = target.id;
  const browser = await connect();
  try {
    for (const width of [320, 390]) {
      await browser.viewport(width, 844, 1);
      for (const gameId of games) for (const status of ['verified', 'not_performed', 'unclear']) {
        const url = `${base}/game/score-dev?gameId=${gameId}&status=${status}`;
        await browser.navigate(url);
        await browser.waitFor('!!document.querySelector(\'[data-testid="score-display-preview"]\')', 60000);
        await pause(500);
        const check = await browser.evaluate(`(() => {
          const score = document.querySelector('[data-testid="solo-score-value"]');
          const panel = document.querySelector('[data-testid="solo-score-100"]');
          const box = panel && panel.getBoundingClientRect();
          return { text: document.body.innerText, score: score?.textContent ?? null, scoreLabel: score?.getAttribute('aria-label') ?? null,
            pageWidth: document.documentElement.scrollWidth, viewport: innerWidth,
            panel: box ? { left: box.left, right: box.right, width: box.width, height: box.height,
              scrollWidth: panel.scrollWidth, clientWidth: panel.clientWidth } : null };
        })()`);
        assert(check.text.includes('Synthetic observations · no upload/save'), `${gameId}/${status}: synthetic label missing`);
        assert(check.pageWidth <= width + 1, `${gameId}/${status}: page horizontal overflow`);
        if (status === 'unclear') {
          assert(check.score === null && check.text.includes('Couldn’t verify · no score'), `${gameId}: unclear incorrectly scored`);
        } else {
          const expected = status === 'not_performed' ? 0 : verifiedPoints[gameId];
          assert(check.scoreLabel === `${expected} out of 100 points`, `${gameId}/${status}: expected ${expected}, got ${check.scoreLabel}`);
          assert(check.panel.left >= -1 && check.panel.right <= width + 1 && check.panel.scrollWidth <= check.panel.clientWidth + 1,
            `${gameId}/${status}: score panel overflow`);
          assert(check.text.includes(expectedRules[gameId]), `${gameId}/${status}: rule missing`);
        }
        const screenshot = status === 'verified' || width === 320 && gameId === 'longest-sit' ? `${gameId}-${status}-${width}.png` : null;
        if (screenshot) await browser.screenshot(path.join(__dirname, screenshot));
        report.checks.push({ gameId, status, width, url, expectedPoints: status === 'unclear' ? null : status === 'not_performed' ? 0 : verifiedPoints[gameId],
          displayedScore: check.score, scoreLabel: check.scoreLabel, horizontalOverflow: false, panel: check.panel, screenshot, passed: true });
        console.log(`PASS solo ${gameId} ${status} ${width}`);
      }
      for (const gameId of ['one-more', 'pawrange', 'just-right']) {
        const url = `${base}/game/score-dev?gameId=${gameId}`;
        await browser.navigate(url);
        await browser.waitFor('!!document.querySelector(\'[data-testid="duel-turn-final-result"]\')');
        await pause(400);
        const check = await browser.evaluate(`(() => {
          const board = document.querySelector('[data-testid="duel-turn-scoreboard"]');
          return { text: document.body.innerText, labels: [...board.querySelectorAll('[aria-label]')].map(e => e.getAttribute('aria-label')),
            pageWidth: document.documentElement.scrollWidth, scrollWidth: board.scrollWidth, clientWidth: board.clientWidth };
        })()`);
        const second = gameId === 'one-more' ? 80 : gameId === 'pawrange' ? 66 : 75;
        assert(check.labels.includes('Simulated match score: 100 out of 100') && check.labels.includes(`Simulated match score: ${second} out of 100`), `${gameId}: wrong match score`);
        assert(check.text.includes('Dev results only · No official winner or rewards'), `${gameId}: simulation label missing`);
        assert(check.pageWidth <= width + 1 && check.scrollWidth <= check.clientWidth + 1, `${gameId}: horizontal overflow`);
        const screenshot = width === 320 ? `${gameId}-final-${width}.png` : null;
        if (screenshot) await browser.screenshot(path.join(__dirname, screenshot));
        report.checks.push({ gameId, status: 'simulated_final', width, url, labels: check.labels, horizontalOverflow: false, screenshot, passed: true });
        console.log(`PASS duel ${gameId} ${width}`);
      }
      for (const gameId of games) {
        const url = `${base}/game/play/${gameId}?mode=solo`;
        await browser.navigate(url);
        await browser.waitFor('document.body.innerText.includes("Score out of 100")');
        const check = await browser.evaluate('({text:document.body.innerText,width:document.documentElement.scrollWidth})');
        assert(check.text.includes(expectedRules[gameId]), `${gameId}: preplay rule missing`);
        assert(check.width <= width + 1, `${gameId}: preplay horizontal overflow`);
        const screenshot = width === 320 && gameId === 'longest-sit' || width === 390 && gameId === 'trick-combo'
          ? `${gameId}-preplay-${width}.png` : null;
        if (screenshot) {
          await browser.evaluate('[...document.querySelectorAll("div")].find(e=>e.innerText === "Score out of 100")?.scrollIntoView({block:"start"})');
          await pause(400);
          await browser.screenshot(path.join(__dirname, screenshot));
        }
        report.checks.push({ gameId, status: 'preplay_rule', width, url, horizontalOverflow: false, screenshot, passed: true });
        console.log(`PASS preplay ${gameId} ${width}`);
      }
    }
    report.passed = true;
  } catch (error) {
    report.passed = false;
    report.error = String(error.stack || error);
    await browser.screenshot(path.join(__dirname, 'failure.png')).catch(() => {});
    throw error;
  } finally {
    report.finishedAt = new Date().toISOString();
    await fs.writeFile(path.join(__dirname, 'browser-checks.json'), JSON.stringify(report, null, 2) + '\n');
    browser.close();
    await fetch(`http://127.0.0.1:9337/json/close/${target.id}`).catch(() => {});
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
