import { buttonClassName } from '../ui/buttonStyles';

interface Props {
  userCode: string;
  verificationUri: string;
  title: string;
  openLabel: string;
  codeLabel: string;
  authorizeLabel: string;
  openButtonLabel: string;
  cancelLabel: string;
  onCancel: () => void;
}

export default function TwitchDeviceAuthPanel({
  userCode,
  verificationUri,
  title,
  openLabel,
  codeLabel,
  authorizeLabel,
  openButtonLabel,
  cancelLabel,
  onCancel,
}: Props) {
  return (
    <section className="rounded-xl border border-accent/40 bg-accent/[0.08] p-4 sm:p-5">
      <h2 className="text-base font-semibold tracking-tight text-text">{title}</h2>
      <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm text-text-muted">
        <li>
          {openLabel}{' '}
          <a
            href={verificationUri}
            target="_blank"
            rel="noreferrer"
            className="text-accent-highlight underline underline-offset-2"
          >
            {verificationUri.replace(/^https?:\/\//, '')}
          </a>
        </li>
        <li>
          {codeLabel}{' '}
          <span className="font-mono text-lg font-bold tracking-widest text-text">
            {userCode}
          </span>
        </li>
        <li>{authorizeLabel}</li>
      </ol>
      <div className="mt-4 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => window.open(verificationUri, '_blank', 'noopener,noreferrer')}
          className={buttonClassName({ variant: 'primary' })}
        >
          {openButtonLabel}
        </button>
        <button
          type="button"
          onClick={onCancel}
          className={buttonClassName({ variant: 'secondary' })}
        >
          {cancelLabel}
        </button>
      </div>
    </section>
  );
}
