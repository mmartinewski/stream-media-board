const cueSound = {
  title: 'Cue sound',
  description:
    'Plays a short notification sound when a video, image, or GIF is triggered. Audio clips do not trigger it.',
  loading: 'Loading cue sound settings…',
  obs: {
    title: '1. OBS Browser Source',
    description:
      'In OBS, add a Browser Source using this URL. A 1×1 size is enough because the page is invisible.',
    urlLabel: 'OBS cue source URL',
    copy: 'Copy',
    copied: 'URL copied to the clipboard.',
    copyError: 'Could not copy the URL to the clipboard.',
    monitoringTitle: 'So only you hear it on this PC:',
    monitoringControlAudio: 'In the Browser Source, enable Control audio via OBS.',
    monitoringProperties:
      'Then open Advanced Audio Properties and set the source to Audio Monitoring = Monitor Only (mute output), with no output tracks checked.',
    monitoringDevice:
      'In OBS → Settings → Audio → Advanced, choose your monitoring device (headphones). The ding plays for you but is not sent to the stream or recording.',
    monitoringReconnect: 'The page is invisible and reconnects by itself if OBS reloads the source.',
    statusChecking: 'Checking OBS connection…',
    statusConnected_one: '{{count}} OBS cue source connected',
    statusConnected_other: '{{count}} OBS cue sources connected',
    statusDisconnected: 'No OBS cue source connected',
    testObs: 'Send test ding to OBS',
    testing: 'Sending…',
    testSent_one: 'Test ding sent to {{count}} OBS cue source.',
    testSent_other: 'Test ding sent to {{count}} OBS cue sources.',
    testNoSource:
      'No OBS cue source is connected yet. Add the Browser Source in OBS using the URL above.',
  },
  sound: {
    title: '2. Sound and volume',
    current: 'Current sound',
    fileLabel: 'Sound file',
    custom: 'Custom — {{name}}',
    defaultName: 'Default ding (built-in)',
    useDefault: 'Use default ding',
    removing: 'Removing…',
    importing: 'Importing sound…',
    hint: 'MP3, WAV, OGG, M4A, AAC, OPUS, or WebM — up to 5 MB. The default ding is built into the app.',
    tooLarge: 'Sound file is too large (max 5 MB).',
    imported: 'Custom sound imported: {{name}}.',
    usingDefault: 'Using the default ding again.',
    volumeLabel: 'Cue volume: {{volume}}%',
    volumeNumberLabel: 'Cue volume number',
    volumeHint: '0 mutes the ding. Volume changes are saved automatically and applied live in OBS.',
    testHere: 'Test sound here',
    testHint: 'Plays the sound in this browser tab only (useful to preview the sound and volume).',
  },
} as const;

export default cueSound;
