import { execFileSync } from 'child_process';
import { parse, SemVer } from 'semver';

import {
  getChannel,
  getLatestTagForChannel,
  normalizeTag,
} from './releaseTag.lib';

export type ShippedBundleVersion = {
  tag: string;
  bundleVersion: number;
};

export type EvaluateBundleVersionInput = {
  headBundleVersion: number | null;
  shipped: ShippedBundleVersion[];
  force?: boolean;
};

export type EvaluateBundleVersionResult = {
  ok: boolean;
  error?: string;
  warning?: string;
  headBundleVersion: number | null;
  largest: ShippedBundleVersion | null;
};

// Apple compares CFBundleVersion as an integer, so only digits pass.
export const parseBundleVersion = (raw: unknown): number | null => {
  const text = String(raw ?? '');
  return /^\d+$/.test(text) ? Number(text) : null;
};

export const evaluateBundleVersion = ({
  headBundleVersion,
  shipped,
  force = false,
}: EvaluateBundleVersionInput): EvaluateBundleVersionResult => {
  const largest = shipped.reduce<ShippedBundleVersion | null>(
    (max, item) =>
      max === null || item.bundleVersion > max.bundleVersion ? item : max,
    null
  );

  if (
    largest === null ||
    (headBundleVersion !== null && headBundleVersion > largest.bundleVersion)
  ) {
    return { ok: true, headBundleVersion, largest };
  }

  const problem =
    headBundleVersion === null
      ? 'mac.bundleVersion in electron-builder.json is missing or is not an integer at HEAD.'
      : `mac.bundleVersion at HEAD is ${headBundleVersion}, which is not greater than the largest shipped value ${largest.bundleVersion} (tag ${largest.tag}).`;
  const message =
    `${problem} Apple compares CFBundleVersion as an integer, and the App Store submission fails after the full signed build. ` +
    `Raise mac.bundleVersion in electron-builder.json to an integer above ${largest.bundleVersion}. ` +
    `Read the format rule in docs/build-and-packaging.md.`;

  return force
    ? { ok: true, warning: message, headBundleVersion, largest }
    : { ok: false, error: message, headBundleVersion, largest };
};

const git = (args: string[]): string | null => {
  try {
    return execFileSync('git', args, {
      encoding: 'utf-8',
      stdio: ['pipe', 'pipe', 'pipe'],
    }).trim();
  } catch {
    return null;
  }
};

// Reads the value that a commit ships, not the working tree.
const readBundleVersionAt = (ref: string): number | null => {
  const text = git(['show', `${ref}:electron-builder.json`]);
  if (text === null) return null;
  try {
    return parseBundleVersion(JSON.parse(text).mac?.bundleVersion);
  } catch {
    return null;
  }
};

// Compares HEAD with the value of the latest tag in each channel.
export const checkBundleVersion = ({
  force = false,
}: { force?: boolean } = {}): EvaluateBundleVersionResult => {
  const tags = (git(['tag', '-l']) ?? '').split('\n').filter(Boolean);
  const versions = tags.map(normalizeTag);
  const channels = new Set(
    versions
      .map((tag) => parse(tag))
      .filter((v): v is SemVer => v !== null)
      .map(getChannel)
  );

  const shipped: ShippedBundleVersion[] = [];
  for (const channel of channels) {
    const latest = getLatestTagForChannel(versions, channel);
    if (latest === null) continue;
    const tag =
      tags.find((raw) => normalizeTag(raw) === latest.version) ??
      latest.version;
    const bundleVersion = readBundleVersionAt(tag);
    if (bundleVersion !== null) shipped.push({ tag, bundleVersion });
  }

  return evaluateBundleVersion({
    headBundleVersion: readBundleVersionAt('HEAD'),
    shipped,
    force,
  });
};
