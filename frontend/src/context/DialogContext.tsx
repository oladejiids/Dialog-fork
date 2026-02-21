import React, { createContext, useContext, useState, useCallback, type ReactNode } from 'react';

type DialogType = 'alert' | 'confirm' | 'prompt';

interface DialogOptions {
  title?: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  defaultValue?: string;
  variant?: 'default' | 'destructive';
}

interface DialogState extends DialogOptions {
  type: DialogType;
  isOpen: boolean;
  resolve: (value: any) => void;
}

interface DialogContextType {
  alert: (options: string | DialogOptions) => Promise<void>;
  confirm: (options: string | DialogOptions) => Promise<boolean>;
  prompt: (options: string | DialogOptions) => Promise<string | null>;
  close: (value: any) => void;
  state: DialogState;
}

const DialogContext = createContext<DialogContextType | undefined>(undefined);

export const DialogProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [state, setState] = useState<DialogState>({
    type: 'alert',
    isOpen: false,
    message: '',
    resolve: () => {},
  });

  const showDialog = useCallback((type: DialogType, options: string | DialogOptions) => {
    return new Promise<any>((resolve) => {
      const dialogOptions = typeof options === 'string' ? { message: options } : options;
      setState({
        ...dialogOptions,
        type,
        isOpen: true,
        resolve,
      });
    });
  }, []);

  const alert = useCallback((options: string | DialogOptions) => showDialog('alert', options), [showDialog]);
  const confirm = useCallback((options: string | DialogOptions) => showDialog('confirm', options), [showDialog]);
  const prompt = useCallback((options: string | DialogOptions) => showDialog('prompt', options), [showDialog]);

  const close = useCallback((value: any) => {
    setState((prev) => ({ ...prev, isOpen: false }));
    state.resolve(value);
  }, [state]);

  return (
    <DialogContext.Provider value={{ alert, confirm, prompt, close, state }}>
      {children}
    </DialogContext.Provider>
  );
};

export const useDialog = () => {
  const context = useContext(DialogContext);
  if (!context) {
    throw new Error('useDialog must be used within a DialogProvider');
  }
  return context;
};
