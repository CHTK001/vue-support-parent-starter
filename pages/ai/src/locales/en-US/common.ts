export default {
  // ── Operation Results ──
  saveSuccess: 'Saved successfully',
  saveFailed: 'Save failed',
  deleteSuccess: 'Deleted successfully',
  deleteFailed: 'Delete failed',
  copySuccess: 'Copied',
  copyFailed: 'Copy failed',
  uploadSuccess: 'Uploaded successfully',
  uploadFailed: 'Upload failed',
  updateSuccess: 'Updated successfully',
  updateFailed: 'Update failed',
  createSuccess: 'Created successfully',
  createFailed: 'Create failed',
  renameSuccess: 'Renamed successfully',
  renameFailed: 'Rename failed',
  importSuccess: 'Imported successfully',
  importFailed: 'Import failed',
  exportSuccess: 'Exported successfully',
  exportFailed: 'Export failed',
  operationSuccess: 'Operation successful',
  operationFailed: 'Operation failed',
  resetSuccess: 'Restored to default settings',

  // ── Common Buttons ──
  confirm: 'Confirm',
  cancel: 'Cancel',
  ok: 'OK',
  close: 'Close',
  save: 'Save',
  edit: 'Edit',
  delete: 'Delete',
  rename: 'Rename',
  add: 'Add',
  remove: 'Remove',
  create: 'Create',
  import: 'Import',
  export: 'Export',
  search: 'Search',
  filter: 'Filter',
  refresh: 'Refresh',
  retry: 'Retry',
  reset: 'Reset to Default',
  upload: 'Upload',
  download: 'Download',
  compare: 'Compare',
  original: 'Original',
  colorized: 'Colorized',
  viewLarge: 'Zoom',
  copy: 'Copy',
  cut: 'Cut',
  paste: 'Paste',
  select: 'Select',
  selectAll: 'Select All',
  deselectAll: 'Deselect All',
  enable: 'Enable',
  disable: 'Disable',
  enabled: 'Enabled',
  disabled: 'Disabled',
  back: 'Back',
  next: 'Next',
  previous: 'Previous',
  finish: 'Finish',
  apply: 'Apply',
  clear: 'Clear',
  expand: 'Expand',
  collapse: 'Collapse',
  view: 'View',
  open: 'Open',
  closeAll: 'Close All',
  more: 'More',
  details: 'Details',
  loading: 'Loading...',
  searching: 'Searching...',
  noData: 'No data',
  noResults: 'No results found',

  // ── Status ──
  status: 'Status',
  type: 'Type',
  name: 'Name',
  description: 'Description',
  size: 'Size',
  date: 'Date',
  time: 'Time',
  duration: 'Duration',
  actions: 'Actions',
  remarks: 'Remarks',
  path: 'Path',
  version: 'Version',
  author: 'Author',
  total: 'Total',
  count: 'Count',
  progress: 'Progress',
  speed: 'Speed',
  language: 'Language',
  platform: 'Platform',

  // ── Errors ──
  error: {
    unknown: 'Unknown error',
    network: 'Network error',
    timeout: 'Request timed out',
    unauthorized: 'Unauthorized, please log in again',
    forbidden: 'Access denied',
    notFound: 'Resource not found',
    serverError: 'Server error',
    saveFailed: 'Save failed',
    loadFailed: 'Load failed',
    deleteFailed: 'Delete failed',
    uploadFailed: 'Upload failed',
    downloadFailed: 'Download failed',
    connectionFailed: 'Connection failed',
    operationFailed: 'Operation failed',
  },

  // ── Route Titles ──
  route: {
    chat: 'Chat',
    characters: 'Assistants',
    bots: 'Bots',
    settings: 'Settings',
    plugins: 'Plugins',
    knowledgeBase: 'Knowledge Base',
    scheduler: 'Scheduler',
    models: 'Models',
    login: 'Login',
    password: 'Password Settings',
  },

  // ── Theme Names ──
  theme: {
    default: 'Default',
    brutalist: 'Brutalist',
    blueprint: 'Blueprint',
    steampunk: 'Steampunk',
    y2k: 'Y2K Chrome',
    popComic: 'Pop Comic',
    famicom: 'Famicom',
    eInk: 'E-Ink',
    doodle: 'Doodle',
    cyberpunk: 'Cyberpunk (dark only)',
    wanderingEarth: 'Wandering Earth (dark only)',
  },

  // ── Confirmation Dialogs ──
  confirmDelete: 'Confirm delete?',
  confirmDeleteDesc: 'This action cannot be undone. Continue?',
  confirmClear: 'Confirm clear?',
  confirmClose: 'Confirm close?',
  confirmDiscard: 'Discard current changes?',

  // ── File Types ──
  fileType: {
    image: 'Image',
    video: 'Video',
    audio: 'Audio',
    document: 'Document',
    archive: 'Archive',
    code: 'Code',
    other: 'Other',
    folder: 'Folder',
    file: 'File',
  },

  // ── Sidebar ──
  sidebar: {
    collapse: 'Collapse sidebar',
    expand: 'Expand sidebar',
  },

  // ── Auth ──
  auth: {
    loginFailed: 'Login failed: no token received',
  },

  // ── Common Labels ──
  newWindow: 'New Window',

  // ── Tool Calls ──
  tool: {
    calling: 'Calling tool',
    called: 'Tool called',
    executingSteps: 'Executing {n} steps',
    executedSteps: '{n} steps executed',
  },

  // ── Thinking Effort ──
  thinkingEffort: {
    // 'default' = session does not pin an effort (no thinking_effort sent; vendor default applies)
    default: 'Default',
    // Field label in the model management dialog
    levels: 'Thinking effort levels',
    none: 'None',
    on: 'Thinking Mode',
    low: 'Low',
    medium: 'Medium',
    high: 'High',
    max: 'Max',
    xhigh: 'Extra High',
    fast: 'Fast',
    minimal: 'Minimal',
    minimum: 'Minimum',
  },

  /**
   * Primary (canonical English) thinking effort labels.
   *
   * <p>Effort names are the parameter values of every vendor SDK, so the level
   * popover shows them in English as the main label and the localized name as
   * the subtitle. When the interface language is English the subtitle is
   * identical and is not rendered at all.</p>
   */
  thinkingEffortLabel: {
    default: 'Default',
    none: 'None',
    on: 'On',
    low: 'Low',
    medium: 'Medium',
    high: 'High',
    max: 'Max',
    xhigh: 'Extra High',
    fast: 'Fast',
    minimal: 'Minimal',
    minimum: 'Minimum',
  },

  // ── Context size filter (shared tags for the model selector card & model management) ──
  contextSize: {
    title: 'Context',
    lt32k: '<32K',
    k32to128: '32K-128K',
    k128to256: '128K-256K',
    k256to1m: '256K-1M',
    gte1m: '≥1M',
    unknown: 'Unknown',
    noMatch: 'No models match the selected filters',
  },
}
