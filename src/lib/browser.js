import { chromium } from 'playwright';

// CI では Playwright 同梱の Chromium、手元では CHROME_PATH があればそれを使う
export function launch() {
  return chromium.launch({
    executablePath: process.env.CHROME_PATH || undefined,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu', '--mute-audio', '--autoplay-policy=no-user-gesture-required'],
  });
}
