import { toast } from "sonner";

export type ToastTone = "default" | "success" | "error";

const tones: Record<ToastTone, string> = {
  default: "border-line bg-raised text-fg",
  success: "border-success-100 bg-success-50 text-success-700",
  error: "border-danger-100 bg-danger-50 text-danger-700",
};

/** Toast wrapper with token styling so feedback matches the theme everywhere. */
export function notify(message: string, tone: ToastTone = "default") {
  toast(message, { className: tones[tone] });
}
