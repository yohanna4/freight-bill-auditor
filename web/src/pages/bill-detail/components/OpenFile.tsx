import { ExternalLink, FileText } from 'lucide-react';
import { ApiError, type Api } from '../../../api/client';
import { useAction } from '../../../hooks/use-action';

export interface OpenFileProps {
  issueId: string;
  emailId: string;
  /** The place of the file in its email. */
  number: number;
  filename: string;
  api: Api;
  say: (text: string) => void;
  /** Clearer words than the file name, when there are any. */
  children?: string | undefined;
}

/** Opens the original bill or document in a new tab. */
export function OpenFile({ issueId, emailId, number, filename, api, say, children }: OpenFileProps) {
  const { busy, run } = useAction();
  const open = () => {
    void run(async () => {
      // The tab opens at the click, because browsers block one that opens later.
      const tab = window.open('', '_blank');
      try {
        const address = URL.createObjectURL(await api.file(issueId, emailId, number));
        if (tab) tab.location.href = address;
        else Object.assign(document.createElement('a'), { href: address, download: filename }).click();
      } catch (error) {
        tab?.close();
        say(error instanceof ApiError && error.status === 415 ? 'This type of file only opens in Gmail' : 'The file could not be opened. Try again');
      }
    });
  };
  return (
    <button className="btn file" disabled={busy} onClick={open} aria-label={`${children ?? 'Open'} ${filename} in a new tab`} title={filename}>
      {children !== 'Open' && <FileText />}<span>{busy ? 'Opening…' : children ?? filename}</span><ExternalLink />
    </button>
  );
}
