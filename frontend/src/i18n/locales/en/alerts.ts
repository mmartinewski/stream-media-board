const alerts = {
  title: 'Alert triggers',
  description:
    'Bind a clip or GIF to each Streamer.bot notification type. When the event arrives, the media plays on the overlay using the same settings as manual playback.',
  configured: '{{configured}} of {{total}} types configured',
  loading: 'Loading alert triggers…',
  actions: {
    clip: 'Clip',
    gif: 'GIF',
    test: 'Test',
    testing: 'Testing…',
    remove: 'Remove',
  },
  media: {
    none: 'No media linked',
    animatedGif: 'Animated GIF',
    image: 'Image',
    video: 'Video',
    audio: 'Audio',
  },
  pickers: {
    clipTitle: 'Choose clip',
    gifTitle: 'Choose GIF',
    clipPlaceholder: 'Search clips…',
    gifPlaceholder: 'Search local GIFs…',
    searching: 'Searching…',
    noClips: 'No clips found.',
    noGifs: 'No local GIFs found.',
    close: 'Close',
  },
  kinds: {
    follow: {
      label: 'New follower',
      description: 'Someone follows the channel for the first time.',
    },
    sub: {
      label: 'New subscription',
      description: 'New paid subscription (Tier 1, 2, or 3).',
    },
    sub_prime: {
      label: 'Prime subscription',
      description: 'New subscription using a Prime Gaming benefit.',
    },
    resub: {
      label: 'Subscription renewal',
      description: 'A viewer renews a subscription that was already active.',
    },
    gift_sub: {
      label: 'Gifted subscription',
      description: 'Someone gifts a subscription to another viewer.',
    },
    gift_bomb: {
      label: 'Gift bomb',
      description: 'Someone gifts multiple subscriptions at once.',
    },
    pay_it_forward: {
      label: 'Gift paid forward',
      description: 'A gift recipient pays it forward by gifting someone else on the channel.',
    },
    gift_paid_upgrade: {
      label: 'Gifted sub upgraded',
      description: 'A viewer upgrades a subscription they received as a gift.',
    },
    prime_paid_upgrade: {
      label: 'Prime → paid',
      description: 'A viewer converts a Prime subscription into a paid subscription.',
    },
    cheer: {
      label: 'Bits',
      description: 'A viewer sends bits, with or without a chat message.',
    },
    raid: {
      label: 'Incoming raid',
      description: 'Another channel redirects viewers to your stream.',
    },
    channel_points: {
      label: 'Channel points',
      description: 'A viewer redeems a channel points reward.',
    },
    hype_train_start: {
      label: 'Hype Train',
      description: 'A Hype Train starts on the stream.',
    },
    hype_train_level: {
      label: 'Hype Train level',
      description: 'The Hype Train levels up.',
    },
    hype_train_end: {
      label: 'Hype Train ended',
      description: 'The Hype Train ends.',
    },
    unknown: {
      label: 'Event',
      description: 'Event not recognized by the app.',
    },
  },
} as const;

export default alerts;
