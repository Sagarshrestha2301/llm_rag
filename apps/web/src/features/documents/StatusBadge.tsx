import { AlertCircle, CheckCircle2, Clock, Loader2 } from "lucide-react";
import { Badge } from "../../components/ui/card";
import type { DocumentStatus } from "../../types";

export function StatusBadge({ status }: { status: DocumentStatus | string }) {
  if (status === "ready") {
    return (
      <Badge tone="success">
        <CheckCircle2 className="h-3 w-3" aria-hidden="true" /> Ready
      </Badge>
    );
  }
  if (status === "failed") {
    return (
      <Badge tone="danger">
        <AlertCircle className="h-3 w-3" aria-hidden="true" /> Failed
      </Badge>
    );
  }
  if (status === "processing") {
    return (
      <Badge tone="accent">
        <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" /> Processing
      </Badge>
    );
  }
  return (
    <Badge tone="warning">
      <Clock className="h-3 w-3" aria-hidden="true" /> Pending
    </Badge>
  );
}
