import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

import { app } from 'electron';

import { logger } from '../../logging';
import { safeSelect, select } from '../../store';
import type { PersistableValues } from '../PersistableValues';
import { selectPersistableValues } from '../selectors';

export const STATE_CLI_ENV_VAR = 'ROCKETCHAT_ENABLE_STATE_CLI';

const REJECTED_LOAD_STATE_KEYS = new Set([
  'trustedCertificates',
  'notTrustedCertificates',
  'externalProtocols',
  'servers',
  'allowedJitsiServers',
  'allowedNTLMCredentialsDomains',
  'isNTLMCredentialsEnabled',
  'updateChannel',
  'isDeveloperModeEnabled',
  'downloads',
  '__proto__',
  'constructor',
  'prototype',
]);

export const isStateCliEnabled = (): boolean => {
  const envValue = process.env[STATE_CLI_ENV_VAR]?.trim().toLowerCase();
  if (envValue === '1' || envValue === 'true') {
    return true;
  }

  try {
    if (typeof app?.isPackaged === 'boolean') {
      return !app.isPackaged;
    }
  } catch {
    // app may not be available in isolated test environments
  }

  return false;
};

export const getCommandLineSwitch = (
  switchName: string,
  argv: string[] = process.argv
): string | null => {
  const prefix = `--${switchName}=`;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith(prefix)) {
      return arg.slice(prefix.length).replace(/^['"]|['"]$/g, '');
    }
    if (arg === `--${switchName}`) {
      const nextArg = argv[i + 1];
      if (nextArg && !nextArg.startsWith('-')) {
        return nextArg.replace(/^['"]|['"]$/g, '');
      }
    }
  }

  try {
    if (app?.commandLine?.hasSwitch?.(switchName)) {
      const val = app.commandLine.getSwitchValue(switchName);
      if (val) {
        return val.replace(/^['"]|['"]$/g, '');
      }
    }
  } catch {
    // app.commandLine may not be available in test/isolated environments
  }

  return null;
};

export const loadStateFromCli = async (
  customPath?: string
): Promise<Partial<PersistableValues>> => {
  const statePath = customPath ?? getCommandLineSwitch('load-state');
  if (!statePath) {
    return {};
  }

  if (!isStateCliEnabled()) {
    logger.warn(
      `Ignoring CLI --load-state because state CLI flags are only enabled in unpackaged builds or when ${STATE_CLI_ENV_VAR}=1`
    );
    return {};
  }

  try {
    const resolvedPath = path.resolve(process.cwd(), statePath);
    const content = await fs.promises.readFile(resolvedPath, 'utf8');
    const json = JSON.parse(content);
    if (json && typeof json === 'object' && !Array.isArray(json)) {
      const sanitized: Partial<PersistableValues> = {};
      const rejectedKeys: string[] = [];

      for (const [key, value] of Object.entries(json)) {
        if (REJECTED_LOAD_STATE_KEYS.has(key)) {
          rejectedKeys.push(key);
          continue;
        }
        (sanitized as Record<string, unknown>)[key] = value;
      }

      if (rejectedKeys.length > 0) {
        logger.warn(
          `Rejected disallowed keys in CLI --load-state: ${rejectedKeys.join(', ')}`
        );
      }

      logger.info(
        `Loaded initial state from CLI --load-state: ${resolvedPath}`
      );
      return sanitized;
    }
  } catch (error) {
    logger.error(
      `Failed to load state from CLI --load-state (${statePath}):`,
      error
    );
  }
  return {};
};

export const exportStateToCli = (customPath?: string): void => {
  const exportPath = customPath ?? getCommandLineSwitch('export-state');
  if (!exportPath) {
    return;
  }

  if (!isStateCliEnabled()) {
    logger.warn(
      `Ignoring CLI --export-state because state CLI flags are only enabled in unpackaged builds or when ${STATE_CLI_ENV_VAR}=1`
    );
    return;
  }

  try {
    const resolvedPath = path.resolve(process.cwd(), exportPath);
    if (
      path.basename(resolvedPath).toLowerCase() === 'overridden-settings.json'
    ) {
      logger.error(
        `Refusing to export CLI state over startup policy file: ${resolvedPath}`
      );
      return;
    }
    fs.mkdirSync(path.dirname(resolvedPath), { recursive: true });
    const state = safeSelect
      ? safeSelect(selectPersistableValues)
      : select(selectPersistableValues);
    if (state) {
      const temporaryPath = `${resolvedPath}.${crypto.randomUUID()}.tmp`;
      let tempFileCreated = false;
      try {
        fs.writeFileSync(temporaryPath, JSON.stringify(state, null, 2), {
          encoding: 'utf8',
          flag: 'wx',
          mode: 0o600,
        });
        tempFileCreated = true;
        fs.renameSync(temporaryPath, resolvedPath);
      } catch (writeError) {
        if (tempFileCreated) {
          fs.rmSync(temporaryPath, { force: true });
        }
        throw writeError;
      }
      logger.info(
        `Exported persisted state to CLI --export-state: ${resolvedPath}`
      );
    }
  } catch (error) {
    logger.error(
      `Failed to export state to CLI --export-state (${exportPath}):`,
      error
    );
  }
};
