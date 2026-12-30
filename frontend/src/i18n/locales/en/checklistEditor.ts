const checklistEditor = {
  tabs: {
    itemBehavior: 'Item behavior',
  },
  panel: {
    maxDisplayLabel: 'Max display time (seconds, 0 = until manual hide)',
    maxDisplayHint:
      'Applies when the checklist is shown manually or is already visible. Item toggle previews use their own timeout in Item behavior.',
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
