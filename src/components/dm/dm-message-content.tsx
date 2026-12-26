import { useEffect, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";
import { Linkify } from "@/components/linkify";
import { copyText } from "@/lib/clipboard-text";
import { useT } from "@/lib/i18n";

export function DmMessageText({ text }: { text: string }) {
  return (
    <p
      dir="auto"
      className="select-text whitespace-pre-wrap text-start [unicode-bidi:plaintext] [overflow-wrap:anywhere] [&_button]:max-w-full [&_button]:select-text [&_button]:text-start [&_button]:text-inherit [&_button]:decoration-current [&_button]:[direction:ltr] [&_button]:[unicode-bidi:isolate] [&_button]:focus-visible:outline-2 [&_button]:focus-visible:outline-offset-2 [&_button]:focus-visible:outline-current"
      onClickCapture={(event) => {
        if (event.detail === 0) return;
        const selection = window.getSelection();
        if (
          selection &&
          !selection.isCollapsed &&
          Array.from({ length: selection.rangeCount }, (_, index) =>
            selection.getRangeAt(index),
          ).some((range) => range.intersectsNode(event.currentTarget))
        ) {
          event.preventDefault();
          event.stopPropagation();
        }
      }}
    >
      <Linkify text={text} />
    </p>
  );
}

export function DmCopyMessage({ text }: { text: string }) {
  const t = useT();
  const [status, setStatus] = useState<"idle" | "copying" | "copied" | "error">("idle");
  const request = useRef(0);
  useEffect(() => {
    setStatus("idle");
    return () => {
      request.current++;
    };
  }, [text]);
  useEffect(() => {
    if (status !== "copied") return;
    const timer = window.setTimeout(() => setStatus("idle"), 1600);
    return () => window.clearTimeout(timer);
  }, [status]);
  const copy = async () => {
    const id = ++request.current;
    setStatus("copying");
    try {
      const copied = await copyText(text);
      if (request.current === id) setStatus(copied ? "copied" : "error");
    } catch {
      if (request.current === id) setStatus("error");
    }
  };
  return (
    <>
      <button
        type="button"
        onClick={() => void copy()}
        disabled={status === "copying"}
        aria-busy={status === "copying"}
        aria-label={t("Copy message")}
        title={t(status === "copied" ? "Copied" : "Copy message")}
        className="grid size-7 shrink-0 place-items-center rounded-md text-ink-muted hover:bg-elevated focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-50"
      >
        {status === "copied" ? <Check size={13} aria-hidden /> : <Copy size={13} aria-hidden />}
      </button>
      <span role="status" className="sr-only">
        {status === "copied" ? t("Copied") : ""}
      </span>
      {status === "error" && (
        <span role="alert" className="text-danger">
          {t("Could not copy to the clipboard.")}
        </span>
      )}
    </>
  );
}
