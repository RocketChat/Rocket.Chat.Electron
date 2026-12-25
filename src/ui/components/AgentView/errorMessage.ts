/** The words of an error for the user, without the prefix that Electron puts on an IPC error. */
export const errorMessage = (error: unknown) =>
  (error instanceof Error ? error.message : String(error)).replace(
    /^Error invoking remote method '[^']*': (?:\w*Error: )?/,
    ''
  );
