const checklistEditor = {
  header: {
    back: 'Checklists',
    onAir: 'On air',
    autoSave: 'Auto-save',
    saved: 'All changes saved',
    unsaved: 'Unsaved changes',
    autoSaving: 'Saving changes…',
    showOnOverlay: 'Show on overlay',
    hide: 'Hide',
    showPreview: 'Preview',
    hidePreview: 'Hide preview',
    save: 'Save',
    saving: 'Saving…',
  },
  tabs: {
    content: 'Content',
    appearance: 'Appearance',
    behavior: 'Behavior',
  },
  sections: {
    identity: {
      title: 'Identity',
      description: 'Internal checklist name and the title shown on the overlay.',
    },
    content: {
      visibilityNote:
        'Visibility here controls manual Show and Full checklist previews. Changed group only previews ignore column/group visibility and show just the toggled group.',
    },
    background: {
      title: 'Background',
      description: 'Panel background image or color, and transparency.',
    },
    typography: {
      title: 'Typography & colors',
      description: 'Fonts, sizes, colors, and row shading.',
    },
    layout: {
      title: 'Panel layout',
      description: 'Anchor, size, insets, and inner spacing. Watch the live preview while adjusting.',
      fillHeightLabel: 'Fill available height',
      fillHeightHint:
        'Stretches the panel to fill the height between the screen edge insets. The background covers the full area and content scrolls inside when needed.',
      maxHeightDisabledHint:
        'Max height is ignored while Fill available height is on.',
    },
    transitions: {
      title: 'Transitions',
      description: 'Enter and exit animations when the panel appears or hides.',
    },
    panelVisibility: {
      title: 'Panel visibility',
      description:
        'Auto-hide behavior when the checklist is shown manually or is already visible.',
    },
  },
  preview: {
    title: 'Live preview',
    description: 'Local preview — does not affect OBS.',
    hideLocal: 'Hide checklist',
    showLocal: 'Show checklist',
    collapse: 'Collapse preview',
    close: 'Close preview',
    empty: 'Enter a panel title to see the preview.',
  },
  panel: {
    maxDisplayLabel: 'Max display time (seconds, 0 = until manual hide)',
    maxDisplayHint:
      'Applies when the checklist is shown manually or is already visible. Item toggle previews use their own timeout in Behavior → Item behavior.',
  },
  itemBehavior: {
    sectionTitle: 'Item behavior',
    sectionDescription:
      'Controls what happens on the overlay when items are checked or unchecked.',
    toggleLabel: 'Show on overlay when an item is checked or unchecked',
    previewScopeLabel: 'Preview content',
    scope: {
      fullLabel: 'Full checklist',
      fullHint:
        'Shows the checklist using its visible columns and groups. Items in hidden columns or groups do not trigger the overlay.',
      changedGroupLabel: 'Changed group only',
      changedGroupHint:
        'Shows only the group containing the toggled item, even if its column or group is hidden. Uses the width of one column from the full checklist. Visibility settings are not changed.',
    },
    timeoutLabel: 'Hide item preview after',
    timeoutUnit: 'seconds',
    timeoutHint:
      'Applies when the overlay opens because of an item toggle. If the checklist is already visible, its own auto-hide setting still applies.',
    previewNote:
      'Preview on this page is local and does not depend on OBS or on these timeouts.',
  },
} as const;

export default checklistEditor;
