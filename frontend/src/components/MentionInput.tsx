import { useQuery } from "@tanstack/react-query";
import { forwardRef, useEffect, useId, useImperativeHandle, useRef, useState, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import Avatar from "@/components/Avatar";
import { Input } from "@/components/ui/Input";
import { useAuth } from "@/contexts/AuthContext";
import { api, type User } from "@/lib/api";
import { cn, displayName, formatHandle } from "@/lib/utils";

/** The "@..." being typed right before the caret. A name may be typed in any script; the username is what goes in. */
const ACTIVE_MENTION = /(?:^|\s)@([^\s@]{1,30})$/u;

type Props = {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
};

/**
 * A comment field that suggests members after "@". Choosing one writes @username into the text,
 * which the server turns into a mention (a link and a notification).
 */
const MentionInput = forwardRef<HTMLInputElement, Props>(function MentionInput({ value, onChange, placeholder, className }, ref) {
  const { t } = useTranslation();
  const { user: me } = useAuth();
  const inputRef = useRef<HTMLInputElement>(null);
  useImperativeHandle(ref, () => inputRef.current as HTMLInputElement);
  const listId = useId();
  const [query, setQuery] = useState<string | null>(null);
  const [debounced, setDebounced] = useState("");
  const [active, setActive] = useState(0);

  const readQuery = (text: string, caret: number | null) => {
    const match = text.slice(0, caret ?? text.length).match(ACTIVE_MENTION);
    setQuery(match ? match[1] : null);
    setActive(0);
  };

  useEffect(() => {
    if (!query) return;
    const timer = window.setTimeout(() => setDebounced(query), 200);
    return () => window.clearTimeout(timer);
  }, [query]);

  const { data: results = [] } = useQuery({
    queryKey: ["mention-search", debounced],
    queryFn: () => api.searchUsers(debounced),
    enabled: Boolean(query) && debounced.length > 0,
    staleTime: 60_000,
  });
  const suggestions: User[] = query ? results.filter((u) => u.username && u.id !== me?.id).slice(0, 6) : [];
  const open = suggestions.length > 0;

  const choose = (person: User) => {
    const input = inputRef.current;
    const caret = input?.selectionStart ?? value.length;
    const before = value.slice(0, caret).replace(/@[^\s@]*$/u, `@${person.username} `);
    const next = before + value.slice(caret).replace(/^\S*\s?/u, "");
    onChange(next);
    setQuery(null);
    requestAnimationFrame(() => {
      input?.focus();
      input?.setSelectionRange(before.length, before.length);
    });
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (!open) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      setActive((i) => (i + step + suggestions.length) % suggestions.length);
    } else if (event.key === "Enter" || event.key === "Tab") {
      event.preventDefault();
      choose(suggestions[active]);
    } else if (event.key === "Escape") {
      event.preventDefault();
      setQuery(null);
    }
  };

  return (
    <div className="relative flex-1 min-w-0">
      <Input
        ref={inputRef}
        value={value}
        placeholder={placeholder}
        aria-label={placeholder}
        className={className}
        dir="auto"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open ? `${listId}-${active}` : undefined}
        onChange={(event) => {
          onChange(event.target.value);
          readQuery(event.target.value, event.target.selectionStart);
        }}
        onClick={(event) => readQuery(event.currentTarget.value, event.currentTarget.selectionStart)}
        onKeyDown={onKeyDown}
        onBlur={() => window.setTimeout(() => setQuery(null), 150)}
      />
      {open && (
        <ul
          id={listId}
          role="listbox"
          aria-label={t("mentions.suggestions")}
          className="absolute bottom-full z-30 mb-1 w-full max-w-xs overflow-hidden rounded-xl border border-border bg-card py-1 shadow-xl"
        >
          {suggestions.map((person, index) => (
            <li
              key={person.id}
              id={`${listId}-${index}`}
              role="option"
              aria-selected={index === active}
              onMouseDown={(event) => {
                event.preventDefault();
                choose(person);
              }}
              onMouseEnter={() => setActive(index)}
              className={cn("flex cursor-pointer items-center gap-2 px-3 py-2", index === active && "bg-muted/70")}
            >
              <Avatar user={person} size="xs" />
              <span className="min-w-0">
                <span className="block truncate text-sm font-medium">{displayName(person)}</span>
                <span className="block truncate text-xs text-muted-foreground" dir="ltr">{formatHandle(person)}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
});

export default MentionInput;
