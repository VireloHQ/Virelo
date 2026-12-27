import { useCallback, useEffect, useRef, useState } from 'react';
import { listen } from '@tauri-apps/api/event';
import { ConfirmationDialog } from '@virelo/web-ui/components/ConfirmationDialog.tsx';
import { invoke } from './bridge';
import { msg } from './i18n';

const labels = {
  update: 'Install and restart',
  stop: 'Stop server',
  restart: 'Restart server',
  share: 'Restart and share',
  interface: 'Restart and share',
  reset: 'Reset password',
  profile: 'Use profile',
  add: 'Add for this run',
  import: 'Add folder'
} as const;

type Prompt = {
  id: number;
  action: keyof typeof labels;
  message: string;
  details: string[];
};

export function useDesktopConfirmations() {
  const [prompt, setPrompt] = useState<Prompt>();
  const revision = useRef(0);
  const refresh = useCallback(async () => {
    const current = ++revision.current;
    const [first] = await invoke<Prompt[]>('pending_confirmations');
    if (current === revision.current) setPrompt(first);
  }, []);
  useEffect(() => {
    let active = true;
    const update = () => { if (active) void refresh().catch(() => {}); };
    const listening = listen('confirmation-changed', update);
    // Read the pending prompt after subscribing so launch arguments are
    // handled even if the request arrived before the renderer.
    void listening.then(update).catch(() => {});
    return () => {
      active = false;
      revision.current++;
      void listening.then(unlisten => unlisten()).catch(() => {});
    };
  }, [refresh]);
  return { prompt, refresh };
}

export function DesktopConfirmation({ prompt, refresh }: {
  prompt: Prompt;
  refresh: () => Promise<void>;
}) {
  const approved = useRef(false);
  const label = msg(labels[prompt.action]);
  return (
    <ConfirmationDialog
      title={label}
      triggerLabel={label}
      confirmLabel={label}
      confirmVariant={['profile', 'import', 'add', 'update'].includes(prompt.action) ? 'primary' : 'danger'}
      initialOpen="pointer"
      onConfirm={async () => {
        try {
          await invoke('answer_confirmation', { id: prompt.id, approve: true });
          approved.current = true;
        } catch (error) {
          throw new Error(msg(String(error)));
        }
      }}
      onAfterClose={() => {
        const reply = approved.current
          ? Promise.resolve()
          : invoke('answer_confirmation', { id: prompt.id, approve: false });
        void reply.catch(() => {}).then(refresh).catch(() => {});
      }}
    >
      <p>{prompt.action === 'update' ? msg(prompt.message) : prompt.message}</p>
      {prompt.details.map((detail, index) => (
        <p key={index} className="desktop-confirm-detail"><bdi>{detail}</bdi></p>
      ))}
    </ConfirmationDialog>
  );
}
