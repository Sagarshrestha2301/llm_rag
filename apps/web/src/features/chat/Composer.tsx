import { Send, Square } from "lucide-react";
import { useState, type KeyboardEvent } from "react";
import { Button } from "../../components/ui/button";
import { Textarea } from "../../components/ui/field";

interface Props {
  onSend: (question: string) => void;
  onStop?: () => void;
  streaming: boolean;
  disabled?: boolean;
  placeholder?: string;
}

export function Composer({ onSend, onStop, streaming, disabled, placeholder }: Props) {
  const [value, setValue] = useState("");

  const submit = () => {
    const question = value.trim();
    if (!question || streaming || disabled) {
      return;
    }
    onSend(question);
    setValue("");
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      submit();
    }
  };

  return (
    <div className="border-t border-line bg-raised p-3 sm:p-4">
      <div className="mx-auto flex max-w-3xl items-end gap-2">
        <Textarea
          aria-label="Ask a question about your documents"
          placeholder={placeholder ?? "Ask a question about your documents…"}
          value={value}
          onChange={(event) => setValue(event.target.value)}
          onKeyDown={onKeyDown}
          disabled={disabled}
          rows={2}
          className="max-h-40 min-h-[52px] resize-y bg-raised"
        />
        {streaming ? (
          <Button variant="outline" onClick={onStop} aria-label="Stop generating">
            <Square className="h-3.5 w-3.5" aria-hidden="true" /> Stop
          </Button>
        ) : (
          <Button onClick={submit} disabled={disabled || value.trim().length === 0} aria-label="Send question">
            <Send className="h-4 w-4" aria-hidden="true" /> Send
          </Button>
        )}
      </div>
      <p className="mx-auto mt-2 max-w-3xl text-[11px] leading-relaxed text-fg-subtle">
        Enter sends, Shift+Enter adds a new line. Answers are grounded in your PDFs with verified page citations.
      </p>
    </div>
  );
}
