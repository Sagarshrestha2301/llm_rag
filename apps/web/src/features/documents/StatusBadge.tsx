import { AlertCircle, CheckCircle2, Clock, Loader2 } from "lucide-react";
import { Badge } from "../../components/ui/card";
import type { DocumentStatus } from "../../types";

export function StatusBadge({ status }: { status: DocumentStatus | string }) {
  if (status === "ready") {
    return (
      <Badge tone="green">
        <CheckCircle2 className="h-3 w-3" /> Ready
      </Badge>
    );
  }
  if (status === "failed") {
    return (
      <Badge tone="rose">
        <AlertCircle className="h-3 w-3" /> Failed
      </Badge>
    );
  }
  if (status === "processing") {
    return (
      <Badge tone="sky">
        <Loader2 className="h-3 w-3 animate-spin" /> Processing
      </Badge>
    );
  }
  return (
    <Badge tone="amber">
      <Clock className="h-3 w-3" /> Pending
    </Badge>
  );
}
