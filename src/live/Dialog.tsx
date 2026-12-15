import React, { useEffect, useId, useRef } from "react";
import { X } from "lucide-react";

export function Dialog({
  title,
  onClose,
  children,
  error,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  error?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleID = useId();
  useEffect(() => {
    const dialog = ref.current!;
    const opener = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    dialog.showModal();
    document.body.style.overflow = "hidden";
    return () => {
      dialog.close();
      document.body.style.overflow = overflow;
      if (opener?.isConnected) opener.focus();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className="live-dialog"
      aria-labelledby={titleID}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="live-dialog-header">
        <h2 id={titleID}>{title}</h2>
        <button
          type="button"
          className="live-icon"
          aria-label="Close / بستن"
          onClick={onClose}
        >
          <X size={20} />
        </button>
      </div>
      <div className="live-dialog-body">
        {error && (
          <div className="live-alert" role="alert">
            {error}
          </div>
        )}
        {children}
      </div>
    </dialog>
  );
}
