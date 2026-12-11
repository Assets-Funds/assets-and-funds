import * as React from 'react';

/**
 * Notificación oscura y breve; el consumidor la posiciona (abajo a la derecha).
 */
export interface ToastProps { tone?: 'info'|'positive'|'negative'; title?: string; description?: string; action?: React.ReactNode; onClose?: () => void; style?: React.CSSProperties; }

export declare function Toast(props: ToastProps): React.JSX.Element;
