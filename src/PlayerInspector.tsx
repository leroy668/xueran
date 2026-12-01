import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight, X } from "lucide-react";

export function PlayerInspector({
  open,
  title,
  onClose,
  onPrevious,
  onNext,
  children,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  onPrevious: () => void;
  onNext: () => void;
  children: ReactNode;
}) {
  const [compact, setCompact] = useState(
    () => window.matchMedia("(max-width: 980px)").matches,
  );
  const dialogRef = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const query = window.matchMedia("(max-width: 980px)");
    const change = () => setCompact(query.matches);
    query.addEventListener("change", change);
    return () => query.removeEventListener("change", change);
  }, []);
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!compact || !dialog || !open) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    dialog.showModal();
    return () => {
      dialog.close();
      document.body.style.overflow = previousOverflow;
    };
  }, [compact, open]);
  useEffect(() => {
    if (dialogRef.current) dialogRef.current.scrollTop = 0;
  }, [title]);
  const content = (
    <>
      <header className="inspector-toolbar">
        <strong>{title}</strong>
        <div>
          <button
            className="icon-button"
            aria-label="上一位玩家"
            onClick={onPrevious}
          >
            <ChevronLeft size={18} />
          </button>
          <button
            className="icon-button"
            aria-label="下一位玩家"
            onClick={onNext}
          >
            <ChevronRight size={18} />
          </button>
          {compact ? (
            <button
              className="icon-button"
              aria-label="关闭玩家详情"
              autoFocus
              onClick={onClose}
            >
              <X size={18} />
            </button>
          ) : null}
        </div>
      </header>
      {children}
    </>
  );
  if (!compact) return <div className="player-inspector">{content}</div>;
  return (
    <dialog
      ref={dialogRef}
      className="player-inspector-sheet"
      aria-label="玩家详情"
      onCancel={onClose}
      onClick={(event) => {
        if (event.target !== event.currentTarget) return;
        const bounds = event.currentTarget.getBoundingClientRect();
        if (
          event.clientX < bounds.left ||
          event.clientX > bounds.right ||
          event.clientY < bounds.top ||
          event.clientY > bounds.bottom
        )
          onClose();
      }}
    >
      {open ? content : null}
    </dialog>
  );
}
