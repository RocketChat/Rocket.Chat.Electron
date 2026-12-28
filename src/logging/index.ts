import fs from 'fs';
import path from 'path';

import type { WebContents } from 'electron';
import { app, ipcMain } from 'electron';
import log from 'electron-log';

import { ownerOnlyFileMode } from '../app/main/ownerOnlyFile';
import { isServerPageUrl } from '../servers/common';
import { select, watch } from '../store';
import type { RootState } from '../store/rootReducer';
import {
  getHost,
  getLogContext,
  formatLogContext,
  cleanupServerContext,
  registerWebContentsServer,
} from './context';
import { LogDeduplicator } from './dedup';
import { isExpectedError } from './expectedErrors';
import { logLoggingFailure } from './fallback';
import { createPrivacyHook, redactSensitiveData } from './privacy';

// Shared dedup instance — created once, used by both file hook and IPC handler
let logDeduplicator: LogDeduplicator | null = null;

const originalConsole = {
  log: console.log.bind(console),
  info: console.info.bind(console),
  warn: console.warn.bind(console),
  error: console.error.bind(console),
  debug: console.debug.bind(console),
};

// Enhanced console override with context
const overrideConsole = () => {
  try {
    // Override console.log to use electron-log debug level with context
    console.log = (...args: any[]) => {
      const context = getLogContext();
      const contextStr = formatLogContext(context);
      log.debug(contextStr, ...args);
    };

    // Override console.info to use electron-log info level with context
    console.info = (...args: any[]) => {
      const context = getLogContext();
      const contextStr = formatLogContext(context);
      log.info(contextStr, ...args);
    };

    // Override console.warn to use electron-log warn level with context
    console.warn = (...args: any[]) => {
      const context = getLogContext();
      const contextStr = formatLogContext(context);
      log.warn(contextStr, ...args);
    };

    // Override console.error to use electron-log error level with context
    console.error = (...args: any[]) => {
      // An expected error is logged by the code that threw it, not here.
      if (args.some(isExpectedError)) return;
      const context = getLogContext();
      const contextStr = formatLogContext(context);
      log.error(contextStr, ...args);
    };

    // Override console.debug to use electron-log debug level with context
    console.debug = (...args: any[]) => {
      const context = getLogContext();
      const contextStr = formatLogContext(context);
      log.debug(contextStr, ...args);
    };

    // Add a way to access original console if needed
    (console as any).original = originalConsole;
  } catch (error) {
    // If override fails, restore original console
    Object.assign(console, originalConsole);
    originalConsole.warn('Failed to override console methods:', error);
  }
};

// Enhanced logging function with context
export const logWithContext = (
  level: 'debug' | 'info' | 'warn' | 'error',
  webContentsInstance?: WebContents,
  ...args: any[]
) => {
  const context = getLogContext(webContentsInstance);
  const contextStr = formatLogContext(context);

  switch (level) {
    case 'debug':
      log.debug(contextStr, ...args);
      break;
    case 'info':
      log.info(contextStr, ...args);
      break;
    case 'warn':
      log.warn(contextStr, ...args);
      break;
    case 'error':
      log.error(contextStr, ...args);
      break;
  }
};

// Simple configuration that works in both main and renderer processes
const configureLogging = () => {
  try {
    // Only configure transports if they exist (main process)
    if (log.transports?.console && log.transports?.file) {
      // Set log level based on environment
      if (process.env.NODE_ENV === 'development') {
        log.transports.console.level = 'debug';
        log.transports.file.level = 'debug';
      } else {
        log.transports.console.level = 'info';
        log.transports.file.level = 'info';
      }

      // Configure file transport with enhanced format
      log.transports.file.maxSize = 10 * 1024 * 1024; // 10MB
      log.transports.file.format =
        '[{y}-{m}-{d} {h}:{i}:{s}.{ms}] [{level}] {text}';
      // Enable async writes — batches multiple log lines into single fs.writeFile calls
      (log.transports.file as any).sync = false;
      // electron-log creates main.log on rotation too, so the mode lives in the transport
      log.transports.file.writeOptions = {
        ...log.transports.file.writeOptions,
        mode: ownerOnlyFileMode,
      };
      // Let electron-log use its default path: ~/Library/Logs/{app name}/main.log

      // Configure console transport with enhanced format
      log.transports.console.format =
        '[{y}-{m}-{d} {h}:{i}:{s}.{ms}] [{level}] {text}';

      // Whoever started the app can close its output while it runs. Unhandled,
      // that error is logged, which fails again, without end.
      for (const output of [process.stdout, process.stderr]) {
        output?.on('error', () => undefined);
      }

      // Use original console to prevent recursion when console is overridden
      log.transports.console.writeFn = ({ message }) => {
        originalConsole.log(...message.data);
      };

      // Add privacy hook FIRST so all data is redacted before other hooks
      log.hooks.push(createPrivacyHook());

      // Add dedup hook — suppresses repeated non-error messages at the file
      // transport only (console stays verbose for live debugging)
      logDeduplicator = new LogDeduplicator();
      log.hooks.push(logDeduplicator.createFileHook());

      // Add structured NDJSON logging for errors (useful for error reporting)
      const errorJsonlPath = path.join(app.getPath('logs'), 'errors.jsonl');
      const MAX_ERROR_LOG_SIZE = 5 * 1024 * 1024; // 5MB
      const errorJsonlBuffer: string[] = [];
      const ERRORS_FLUSH_INTERVAL_MS = 10_000;
      const MAX_BUFFERED_ERRORS = 50;

      const flushErrorJsonl = (sync = false) => {
        if (errorJsonlBuffer.length === 0) return;
        const batch = errorJsonlBuffer.splice(0);
        const content = batch.join('');

        // Check size and truncate if needed before appending
        try {
          if (fs.existsSync(errorJsonlPath)) {
            const stats = fs.statSync(errorJsonlPath);
            if (stats.size > MAX_ERROR_LOG_SIZE) {
              const fileContent = fs.readFileSync(errorJsonlPath, 'utf-8');
              const lines = fileContent.split('\n');
              const halfIndex = Math.floor(lines.length / 2);
              fs.writeFileSync(
                errorJsonlPath,
                lines.slice(halfIndex).join('\n')
              );
            }
          }
        } catch {
          // Non-critical: truncation failure
        }

        if (sync) {
          try {
            fs.appendFileSync(errorJsonlPath, content, {
              mode: ownerOnlyFileMode,
            });
          } catch (err) {
            originalConsole.error('Failed to write error log:', err);
          }
        } else {
          fs.promises
            .appendFile(errorJsonlPath, content, { mode: ownerOnlyFileMode })
            .catch((err) => {
              originalConsole.error('Failed to write error log:', err);
            });
        }
      };

      const errorFlushTimer = setInterval(
        flushErrorJsonl,
        ERRORS_FLUSH_INTERVAL_MS
      );

      // Hooks run once per transport.
      log.hooks.push((message: any, _transport: unknown, transportName) => {
        if (message.level === 'error' && transportName === 'file') {
          try {
            const rawText = (message.data ?? [])
              .map((item: unknown) => {
                if (typeof item === 'string') return item;
                try {
                  return JSON.stringify(item);
                } catch {
                  return String(item);
                }
              })
              .join(' ');
            errorJsonlBuffer.push(
              `${JSON.stringify({
                timestamp: new Date().toISOString(),
                level: message.level,
                text: redactSensitiveData(rawText),
                version: app.getVersion(),
              })}\n`
            );

            if (errorJsonlBuffer.length >= MAX_BUFFERED_ERRORS) {
              flushErrorJsonl();
            }
          } catch {
            // Ignore JSON logging failures
          }
        }
        return message;
      });

      // Flush error buffer before app quits
      if (process.type === 'browser') {
        app.on('before-quit', () => {
          flushErrorJsonl(true);
          clearInterval(errorFlushTimer);
        });
      }

      // Initialize for renderer processes if we're in main process
      if (process.type === 'browser') {
        log.initialize();
      }

      // Restrict log file permissions to owner-only (0600)
      try {
        const logFilePath = path.join(app.getPath('logs'), 'main.log');
        if (fs.existsSync(logFilePath)) {
          fs.chmodSync(logFilePath, 0o600);
        }
        if (fs.existsSync(errorJsonlPath)) {
          fs.chmodSync(errorJsonlPath, 0o600);
        }
      } catch {
        // Non-critical: chmod may fail on Windows
      }
    }

    // Override console.log to use electron-log
    overrideConsole();
  } catch (error) {
    logLoggingFailure(error, 'configureLogging');
  }

  return log;
};

// Function to setup logging in webviews and all webContents
export const setupWebContentsLogging = () => {
  if (process.type !== 'browser') return;

  try {
    // Use the static import for store instead of dynamic imports
    let selectFunction: typeof select | null = null;

    try {
      selectFunction = select;
    } catch (importError: any) {
      // If store import fails, continue without server context mapping
      console.warn(
        '[main] [app] Store module not available for server context mapping:',
        importError.message
      );
    }

    // Synchronous IPC handler for preload scripts to get their server tag
    ipcMain.on('log-viewer-window/get-server-tag', (event, origin: string) => {
      try {
        if (selectFunction && origin) {
          const servers = selectFunction((state: RootState) => state.servers);
          const matchedServer = servers.find(
            (s: any) => s.url && isServerPageUrl(origin, s.url)
          );
          if (matchedServer?.url) {
            event.returnValue = getHost(matchedServer.url);
            return;
          }
        }
      } catch {
        // Non-critical
      }
      event.returnValue = '';
    });

    // Listen for new webContents creation
    app.on('web-contents-created', (_event, webContents) => {
      // Skip if this is the main renderer process (it already has logging)
      if (webContents.getType() === 'window') return;

      // Tag this webContents with its server context so logs forwarded by the
      // webview preload (src/logging/preload.ts) are attributed to the server.
      webContents.on('dom-ready', () => {
        try {
          // Get server URL for this webContents
          // For webviews, derive from the webContents URL by matching against known servers
          let serverUrl = 'unknown';
          if (selectFunction && webContents.getType() === 'webview') {
            try {
              const currentUrl = webContents.getURL();
              if (currentUrl) {
                const servers = selectFunction(
                  (state: RootState) => state.servers
                );
                const server = servers.find(
                  (s: any) => s.url && isServerPageUrl(currentUrl, s.url)
                );
                serverUrl = server?.url || 'unknown';
              }
            } catch (storeError) {
              logLoggingFailure(
                storeError,
                'setupWebContentsLogging - store access'
              );
            }
          }

          // Register server context early so all logs from this webContents
          // get tagged with the server hostname, even if console injection fails
          if (serverUrl !== 'unknown') {
            registerWebContentsServer(webContents.id, serverUrl);
          }
        } catch (error) {
          logLoggingFailure(
            error,
            'setupWebContentsLogging - webContents injection'
          );
        }
      });

      // Clean up server context when webContents is destroyed
      webContents.on('destroyed', () => {
        cleanupServerContext(webContents.id);
      });
    });
  } catch (error) {
    console.warn('[main] [app] Failed to setup webContents logging:', error);
  }
};

/**
 * Set log level at runtime (useful for debugging without restart)
 */
export const setLogLevel = (
  level: 'error' | 'warn' | 'info' | 'verbose' | 'debug' | 'silly'
): void => {
  if (log.transports?.console) {
    log.transports.console.level = level;
  }
  if (log.transports?.file) {
    log.transports.file.level = level;
  }
  console.info(`[logging] Log level changed to: ${level}`);
};

/**
 * Get current log level
 */
export const getLogLevel = (): string => {
  return (log.transports?.file?.level as string) || 'info';
};

/**
 * Watch the debug logging toggle in Redux and update log level at runtime.
 * Called after store is initialized.
 */
export const setupDebugLoggingWatch = (): void => {
  if (process.type !== 'browser') return;

  try {
    const isEnabled = select((state: RootState) => state.isDebugLoggingEnabled);
    if (isEnabled) {
      setLogLevel('debug');
    }

    watch(
      (state: RootState) => state.isDebugLoggingEnabled,
      (enabled) => {
        setLogLevel(enabled ? 'debug' : 'info');
      }
    );
  } catch {
    // Store may not be initialized yet — will apply on next toggle
  }
};

// Export the configured logger
export const logger = configureLogging();

// Export electron-log for direct use if needed
export default log;

// Export utility functions
export * from './utils';
export * from './context';
export * from './scopes';
export * from './cleanup';
