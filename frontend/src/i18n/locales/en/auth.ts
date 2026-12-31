const auth = {
  loading: 'Checking session…',
  sessionErrorTitle: 'Could not verify your session',
  retry: 'Try again',
  logout: 'Log out',
  loggingOut: 'Logging out…',
  passwordLabel: 'Password',
  login: {
    title: 'Sign in',
    description: 'Enter the admin password to open Stream Media Board.',
    submit: 'Sign in',
    submitting: 'Signing in…',
  },
  setup: {
    title: 'Create admin password',
    description:
      'Set the local administrator password for this machine. It is stored only on this device.',
    confirmLabel: 'Confirm password',
    passwordHint: 'Use at least 8 characters.',
    submit: 'Create password',
    submitting: 'Saving…',
  },
  errors: {
    passwordTooShort: 'Password must be at least 8 characters.',
    passwordMismatch: 'Passwords do not match.',
  },
} as const;

export default auth;
