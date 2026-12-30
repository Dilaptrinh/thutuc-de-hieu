import { useCallback, useEffect, useMemo, useState } from 'react';
import type { DecisionTree as DecisionTreeType, DecisionTreeOption } from '../lib/decision-tree';
import Checklist, { type ChecklistDoc } from './Checklist';
import DecisionTree, { type TreeHistoryEntry } from './DecisionTree';

interface Props {
  code: string;
  tree: DecisionTreeType;
}

function fnv1a(input: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

export default function ProcedureExplorer({ code, tree }: Props) {
  const treeHash = useMemo(() => fnv1a(JSON.stringify(tree)), [tree]);
  const storageKey = `thutuc:checklist:${code}:v${tree.schema_version}:${treeHash}`;
  const prefix = `thutuc:checklist:${code}:`;

  const [history, setHistory] = useState<TreeHistoryEntry[]>([]);
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [hydrated, setHydrated] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState('');

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw) as { checked?: Record<string, unknown> };
        if (parsed && typeof parsed.checked === 'object' && parsed.checked !== null) {
          const next: Record<string, boolean> = {};
          for (const [key, value] of Object.entries(parsed.checked)) {
            if (value === true) next[key] = true;
          }
          setChecked(next);
        }
      }
      let staleFound = false;
      const staleKeys: string[] = [];
      for (let index = 0; index < window.localStorage.length; index += 1) {
        const key = window.localStorage.key(index);
        if (key && key.startsWith(prefix) && key !== storageKey) {
          staleKeys.push(key);
          staleFound = true;
        }
      }
      for (const key of staleKeys) window.localStorage.removeItem(key);
      if (staleFound) {
        setNotice('Danh sách giấy tờ đã thay đổi so với lần trước. Hãy kiểm tra lại các giấy tờ cần chuẩn bị.');
      }
    } catch {
      // trình duyệt chặn localStorage (chế độ riêng tư) → vẫn dùng bình thường trong phiên
    }
    setHydrated(true);
  }, [storageKey, prefix]);

  useEffect(() => {
    if (!hydrated) return;
    try {
      window.localStorage.setItem(storageKey, JSON.stringify({ checked }));
    } catch {
      // bỏ qua lỗi lưu trữ
    }
  }, [checked, hydrated, storageKey]);

  const currentNodeId = history.length > 0 ? history[history.length - 1]!.nextNodeId : tree.start_node_id;
  const currentNode = tree.nodes[currentNodeId];

  const docs: ChecklistDoc[] = useMemo(() => {
    const seen = new Set<string>();
    const list: ChecklistDoc[] = [];
    for (const entry of history) {
      const sourceNode = tree.nodes[entry.nodeId];
      const option = sourceNode && sourceNode.kind === 'question' ? sourceNode.options[entry.optionIndex] : undefined;
      const docIds = option?.add_docs ?? entry.addedDocs;
      for (const docId of docIds) {
        if (seen.has(docId)) continue;
        const def = tree.documents_pool[docId];
        if (!def) continue;
        seen.add(docId);
        list.push({ id: docId, def });
      }
    }
    return list;
  }, [history, tree]);

  const handleAnswer = useCallback(
    (nodeId: string, optionIndex: number, option: DecisionTreeOption) => {
      const entry: TreeHistoryEntry = {
        nodeId,
        optionIndex,
        label: option.label,
        nextNodeId: option.next_node_id,
        addedDocs: option.add_docs,
      };
      setHistory((previous) => [...previous, entry]);
      const nextNode = tree.nodes[option.next_node_id];
      if (nextNode && nextNode.kind === 'result') {
        setAnnouncement(`Kết quả: ${nextNode.summary}`);
      } else {
        setAnnouncement(`Đã chọn ${option.label}.`);
      }
    },
    [tree],
  );

  const handleBack = useCallback(() => {
    if (history.length === 0) return;
    setHistory(history.slice(0, -1));
    setAnnouncement('Đã quay lại câu hỏi trước.');
  }, [history]);

  const handleRestart = useCallback(() => {
    setHistory([]);
    setAnnouncement('Đã làm lại từ đầu.');
  }, []);

  if (!currentNode) {
    return (
      <p className="notice notice-error" role="alert">
        Dữ liệu cây quyết định của thủ tục này chưa hợp lệ. Vui lòng quay lại sau hoặc kiểm tra trực tiếp trên Cổng DVC.
      </p>
    );
  }

  return (
    <div>
      <p className="sr-only" aria-live="polite">
        {announcement}
      </p>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start">
        <DecisionTree
          nodeId={currentNodeId}
          node={currentNode}
          history={history}
          onAnswer={handleAnswer}
          onBack={handleBack}
          onRestart={handleRestart}
        />
        <Checklist
          docs={docs}
          checked={checked}
          onToggle={(docId, value) => setChecked((previous) => ({ ...previous, [docId]: value }))}
          onClear={() => setChecked({})}
          notice={notice}
          hasResult={currentNode.kind === 'result'}
          answeredCount={history.length}
        />
      </div>
    </div>
  );
}
