import type { DecisionTreeNode, DecisionTreeOption } from '../lib/decision-tree';
import { safeHttpUrl } from '../lib/format';

export interface TreeHistoryEntry {
  nodeId: string;
  optionIndex: number;
  label: string;
  nextNodeId: string;
  addedDocs: string[];
}

interface Props {
  nodeId: string;
  node: DecisionTreeNode;
  history: TreeHistoryEntry[];
  onAnswer: (nodeId: string, optionIndex: number, option: DecisionTreeOption) => void;
  onBack: () => void;
  onRestart: () => void;
}

export default function DecisionTree({ nodeId, node, history, onAnswer, onBack, onRestart }: Props) {
  const chosenLabels = history.map((entry) => entry.label).join(' → ');

  if (node.kind === 'question') {
    return (
      <section className="surface p-6 sm:p-8" aria-labelledby="tree-prompt">
        <p className="text-[0.9rem] font-semibold text-accent">Câu hỏi {history.length + 1}</p>
        <h2 id="tree-prompt" className="mt-2 text-[1.55rem] font-bold sm:text-[1.8rem]">
          {node.prompt}
        </h2>
        {node.help_text && <p className="mt-3 max-w-2xl text-[0.97rem] text-ink-soft">{node.help_text}</p>}
        <div className="mt-7 grid gap-3" role="group" aria-label="Lựa chọn trả lời">
          {node.options.map((option, index) => (
            <button
              key={`${option.label}-${index}`}
              type="button"
              className="option-btn"
              onClick={() => onAnswer(nodeId, index, option)}
            >
              {option.label}
            </button>
          ))}
        </div>
        {history.length > 0 && (
          <div className="mt-7 border-t border-line pt-5">
            <p className="text-[0.88rem] text-muted">
              Bạn đã chọn: <span className="font-medium text-ink-soft">{chosenLabels}</span>
            </p>
            <button type="button" className="btn btn-secondary btn-small mt-3" onClick={onBack}>
              Quay lại
            </button>
          </div>
        )}
      </section>
    );
  }

  const portalUrl = safeHttpUrl(node.online_portal_url);
  return (
    <section className="surface p-6 sm:p-8" aria-labelledby="tree-result">
      <p className="text-[0.9rem] font-semibold text-accent">Kết quả</p>
      <h2 id="tree-result" className="mt-2 text-[1.35rem] font-bold sm:text-[1.55rem]">
        {node.summary}
      </h2>

      <dl className="mt-6 grid gap-4 sm:grid-cols-2">
        <div className="rounded-sm bg-paper px-4 py-3">
          <dt className="text-[0.85rem] text-muted">Phí, lệ phí</dt>
          <dd className="mt-1 font-medium">{node.estimated_fee}</dd>
        </div>
        <div className="rounded-sm bg-paper px-4 py-3">
          <dt className="text-[0.85rem] text-muted">Thời hạn giải quyết</dt>
          <dd className="mt-1 font-medium">{node.processing_time}</dd>
        </div>
      </dl>

      {node.steps.length > 0 && (
        <>
          <h3 className="mt-8 text-[1.05rem] font-semibold">Các bước thực hiện</h3>
          <ol className="result-steps mt-4">
            {node.steps.map((step) => (
              <li key={step.order}>
                <p className="font-semibold">{step.title}</p>
                <p className="mt-1 text-[0.95rem] text-ink-soft">{step.detail}</p>
              </li>
            ))}
          </ol>
        </>
      )}

      {portalUrl && (
        <a className="btn mt-8" href={portalUrl} target="_blank" rel="noopener noreferrer">
          Mở Cổng DVC
        </a>
      )}

      <div className="mt-8 border-t border-line pt-5">
        {history.length > 0 && (
          <p className="text-[0.88rem] text-muted">
            Bạn đã chọn: <span className="font-medium text-ink-soft">{chosenLabels}</span>
          </p>
        )}
        <div className="mt-3 flex flex-wrap gap-3">
          {history.length > 0 && (
            <button type="button" className="btn btn-secondary btn-small" onClick={onBack}>
              Quay lại
            </button>
          )}
          <button type="button" className="btn btn-secondary btn-small" onClick={onRestart}>
            Làm lại từ đầu
          </button>
        </div>
      </div>
    </section>
  );
}
