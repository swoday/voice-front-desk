// Studio world. Read only. Every run gets its own clone so cases cannot leak into each other.
import { readFileSync } from 'node:fs';

let cached = null;

export function loadFixture() {
  if (!cached) {
    cached = JSON.parse(readFileSync(new URL('../../fixtures/studio.json', import.meta.url), 'utf8'));
  }
  return cached;
}

export function freshWorld() {
  return structuredClone(loadFixture());
}

export function studioClock(world = loadFixture()) {
  return world.fixture_clock;
}

export function clockMs(world = loadFixture()) {
  return Date.parse(world.fixture_clock);
}
