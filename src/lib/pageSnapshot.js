
import { useEffect } from "react";

let snapshot = {};

export function publishSnapshot(section, data) {
  if (data == null) delete snapshot[section];
  else snapshot[section] = data;
}

export function clearSnapshot(section) {
  delete snapshot[section];
}

export function getSnapshot() {
  return snapshot;
}

export function usePublishSnapshot(section, data) {
  const serialized = data == null ? "" : JSON.stringify(data);
  useEffect(() => {
    publishSnapshot(section, data == null ? null : JSON.parse(serialized));
    return () => clearSnapshot(section);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [section, serialized]);
}
