import {
  Children,
  isValidElement,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Check, ChevronDown, Search } from "lucide-react";

type NativeOptionProps = {
  value?: string | number;
  disabled?: boolean;
  children?: ReactNode;
};
type CompactSelectOption = { value: string; label: string; disabled: boolean };

function getNodeText(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (!node) return "";
  if (Array.isArray(node)) return node.map(getNodeText).join("");
  if (isValidElement<{ children?: ReactNode }>(node))
    return getNodeText(node.props.children);
  return "";
}

function getOptions(children: ReactNode): CompactSelectOption[] {
  const options: CompactSelectOption[] = [];
  Children.forEach(children, (child) => {
    if (!isValidElement<NativeOptionProps>(child) || child.type !== "option")
      return;
    options.push({
      value: String(child.props.value ?? ""),
      label: getNodeText(child.props.children).replace(/\s+/g, " ").trim(),
      disabled: Boolean(child.props.disabled),
    });
  });
  return options;
}

function OptionCopy({ label }: { label: string }) {
  const [title, ...details] = label.split(" · ");
  return (
    <span className="compact-select-copy">
      <strong>{title}</strong>
      {details.length ? <small>{details.join(" · ")}</small> : null}
    </span>
  );
}

export function CompactSelect({
  value,
  children,
  disabled = false,
  ariaLabel,
  "aria-label": nativeAriaLabel,
  className = "",
  onChange,
  onValueChange,
}: {
  value: string;
  children: ReactNode;
  disabled?: boolean;
  ariaLabel?: string;
  "aria-label"?: string;
  className?: string;
  onChange?: (event: { target: { value: string } }) => void;
  onValueChange?: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const listId = useId();
  const options = getOptions(children);
  const selected = options.find((option) => option.value === value);
  const accessibleLabel = ariaLabel ?? nativeAriaLabel ?? "选择选项";
  const searchable = options.length > 8;
  const filtered = options.filter((option) =>
    option.label.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()),
  );

  useEffect(() => {
    if (!open) return;
    const closeOnOutsidePress = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const frame = requestAnimationFrame(() => {
      const selectedOption = rootRef.current?.querySelector<HTMLButtonElement>(
        '[role="option"][aria-selected="true"]:not(:disabled)',
      );
      const firstOption = rootRef.current?.querySelector<HTMLButtonElement>(
        '[role="option"]:not(:disabled)',
      );
      (searchRef.current ?? selectedOption ?? firstOption)?.focus();
    });
    document.addEventListener("pointerdown", closeOnOutsidePress);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("pointerdown", closeOnOutsidePress);
    };
  }, [open]);

  useEffect(() => {
    if (disabled) setOpen(false);
  }, [disabled]);

  return (
    <div
      className={["compact-select", className].filter(Boolean).join(" ")}
      ref={rootRef}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === "Escape" && open) {
          event.preventDefault();
          event.stopPropagation();
          setOpen(false);
          triggerRef.current?.focus();
          return;
        }
        const isArrow = event.key === "ArrowDown" || event.key === "ArrowUp";
        const isBoundary =
          (event.key === "Home" || event.key === "End") &&
          event.target !== searchRef.current;
        if (!isArrow && !isBoundary) return;
        event.preventDefault();
        if (!open) {
          setQuery("");
          setOpen(true);
          return;
        }
        const items = Array.from(
          rootRef.current?.querySelectorAll<HTMLButtonElement>(
            '[role="option"]:not(:disabled)',
          ) ?? [],
        );
        if (!items.length) return;
        const current = items.indexOf(
          document.activeElement as HTMLButtonElement,
        );
        const next =
          event.key === "Home"
            ? 0
            : event.key === "End"
              ? items.length - 1
              : current < 0
                ? event.key === "ArrowUp"
                  ? items.length - 1
                  : 0
                : (current +
                    (event.key === "ArrowUp" ? -1 : 1) +
                    items.length) %
                  items.length;
        items[next].focus();
      }}
    >
      <button
        className={
          open ? "compact-select-trigger open" : "compact-select-trigger"
        }
        type="button"
        ref={triggerRef}
        disabled={disabled}
        aria-label={accessibleLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        onClick={() => {
          setQuery("");
          setOpen((current) => !current);
        }}
      >
        {selected ? <OptionCopy label={selected.label} /> : <span>请选择</span>}
        <ChevronDown size={15} />
      </button>
      {open ? (
        <div className="compact-select-popup">
          {searchable ? (
            <div className="compact-select-search">
              <Search size={15} />
              <input
                ref={searchRef}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="搜索名称或阵营…"
                aria-label={`搜索${accessibleLabel}`}
              />
            </div>
          ) : null}
          <div
            className={
              filtered.length > 6
                ? "compact-select-options many"
                : "compact-select-options"
            }
            id={listId}
            role="listbox"
            aria-label={accessibleLabel}
          >
            {filtered.map((option) => (
              <button
                className={
                  option.value === value
                    ? "compact-select-option active"
                    : "compact-select-option"
                }
                type="button"
                role="option"
                aria-selected={option.value === value}
                disabled={option.disabled}
                key={option.value}
                tabIndex={-1}
                onClick={() => {
                  onChange?.({ target: { value: option.value } });
                  onValueChange?.(option.value);
                  setOpen(false);
                  triggerRef.current?.focus();
                }}
              >
                <OptionCopy label={option.label} />
                {option.value === value ? <Check size={14} /> : null}
              </button>
            ))}
          </div>
          {!filtered.length ? (
            <p className="compact-select-empty" role="status">
              没有匹配的选项，试试其他关键词。
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
