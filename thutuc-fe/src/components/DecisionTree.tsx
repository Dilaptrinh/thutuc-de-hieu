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
  const scrollToChecklist = (): void => {
    const el = document.getElementById('to-khai');
    el?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  };

  if (node.kind === 'question') {
    return (
      <section className="sheet p-5 sm:p-8" aria-labelledby="tree-prompt">
        <p className="flex items-center gap-2 text-[0.86rem] font-bold text-accent">
          <span aria-hidden="true" className="inline-flex h-5 min-w-5 items-center justify-center rounded-[3px] bg-accent px-1 text-[0.74rem] font-extrabold text-white">
            {history.length + 1}
          </span>
          Câu hỏi
        </p>
        <h2 id="tree-prompt" className="mt-2.5 text-[1.45rem] font-extrabold sm:text-[1.8rem]">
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
    <section className="sheet p-5 sm:p-8" aria-labelledby="tree-result">
      <p className="text-[0.86rem] font-bold text-accent">Kết quả</p>
      <h2 id="tree-result" className="mt-2 text-[1.3rem] font-extrabold sm:text-[1.6rem]">
        {node.summary}
      </h2>

      <dl className="mt-6 grid gap-3 sm:grid-cols-2">
        <div className="rounded-[4px] border border-line bg-paper px-4 py-3">
          <dt className="text-[0.82rem] font-semibold text-muted">Phí, lệ phí</dt>
          <dd className="mt-1 font-semibold">{node.estimated_fee}</dd>
        </div>
        <div className="rounded-[4px] border border-line bg-paper px-4 py-3">
          <dt className="text-[0.82rem] font-semibold text-muted">Thời hạn giải quyết</dt>
          <dd className="mt-1 font-semibold">{node.processing_time}</dd>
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
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" className="btn btn-secondary btn-small" onClick={scrollToChecklist}>
            Xem tờ khai
          </button>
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
