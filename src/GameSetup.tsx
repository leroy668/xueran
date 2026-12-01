import { useState } from "react";
import { ArrowRight, Minus, Plus, Sparkles } from "lucide-react";
import { scripts } from "./data";

export function GameSetup({
  scriptId,
  onStart,
  onExample,
  onAddPlayer,
}: {
  scriptId: string;
  onStart: (count: number, scriptId: string) => void;
  onExample: () => void;
  onAddPlayer: () => void;
}) {
  const [count, setCount] = useState(7);
  const [selectedScript, setSelectedScript] = useState(scriptId);
  return (
    <section className="game-setup" aria-labelledby="setup-title">
      <span className="setup-kicker">准备开局</span>
      <h2 id="setup-title">今晚，谁将坐在钟楼下？</h2>
      <p className="setup-intro">选好剧本和人数，一次准备所有座位与角色。</p>
      <fieldset className="setup-scripts">
        <legend>选择剧本</legend>
        {scripts.map((script) => (
          <label
            className={
              selectedScript === script.id
                ? "setup-script selected"
                : "setup-script"
            }
            key={script.id}
          >
            <input
              type="radio"
              name="setup-script"
              value={script.id}
              checked={selectedScript === script.id}
              onChange={() => setSelectedScript(script.id)}
            />
            <span>
              <strong>{script.name}</strong>
              <small>{script.subtitle}</small>
            </span>
          </label>
        ))}
      </fieldset>
      <div className="setup-bottom">
        <div className="setup-count-group">
          <span id="setup-count-label">玩家人数</span>
          <div
            className="setup-count"
            role="group"
            aria-labelledby="setup-count-label"
          >
            <button
              type="button"
              aria-label="减少开局人数"
              disabled={count <= 5}
              onClick={() => setCount(count - 1)}
            >
              <Minus size={18} />
            </button>
            <output aria-live="polite">
              <strong>{count}</strong> 人
            </output>
            <button
              type="button"
              aria-label="增加开局人数"
              disabled={count >= 15}
              onClick={() => setCount(count + 1)}
            >
              <Plus size={18} />
            </button>
          </div>
          <small>支持 5–15 人自动配角</small>
        </div>
        <button
          className="primary-button setup-start"
          onClick={() => onStart(count, selectedScript)}
        >
          准备 {count} 人局
          <ArrowRight size={18} />
        </button>
      </div>
      <div className="setup-alternatives">
        <button onClick={onExample}>
          <Sparkles size={15} />
          先试试 7 人示例
        </button>
        <button onClick={onAddPlayer}>
          手动逐个添加座位
          <ArrowRight size={14} />
        </button>
      </div>
    </section>
  );
}
