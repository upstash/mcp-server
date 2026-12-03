export const config = {
  apiKey: "",
  email: "",
  boxApiKey: "",
  disableTelemetry: false,
  readonly: false,
  /**
   * Directories box_upload may read from. Empty means "no restriction"; the
   * server only runs on stdio, as the user's own process.
   */
  uploadRoots: [] as string[],
};
