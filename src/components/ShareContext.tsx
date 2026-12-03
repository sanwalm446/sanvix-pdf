import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type { ShareableFilePayload } from '../utils/shareLogic';
import { ShareFileModal } from './ShareFileModal';

interface ShareContextValue {
  workspaceFile: ShareableFilePayload | null;
  setWorkspaceFile: (payload: ShareableFilePayload | null) => void;
  openShareModal: (payload: ShareableFilePayload) => void;
}

const ShareContext = createContext<ShareContextValue | null>(null);

export function ShareProvider({ children }: { children: ReactNode }) {
  const [workspaceFile, setWorkspaceFile] = useState<ShareableFilePayload | null>(null);
  const [modalPayload, setModalPayload] = useState<ShareableFilePayload | null>(null);

  const openShareModal = useCallback((payload: ShareableFilePayload) => {
    setModalPayload(payload);
  }, []);

  const value = useMemo(
    () => ({
      workspaceFile,
      setWorkspaceFile,
      openShareModal,
    }),
    [workspaceFile, openShareModal]
  );

  return (
    <ShareContext.Provider value={value}>
      {children}
      <ShareFileModal payload={modalPayload} onClose={() => setModalPayload(null)} />
    </ShareContext.Provider>
  );
}

export function useShareFile(): ShareContextValue {
  const ctx = useContext(ShareContext);
  if (!ctx) {
    throw new Error('useShareFile must be used inside ShareProvider');
  }
  return ctx;
}
