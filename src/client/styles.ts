export const DEEPSEEK_BOT_CSS = `
.dsbot-page {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  color: var(--dsw-alias-label-primary);
  background: var(--dsw-alias-bg-base);
  font-size: 13px;
  line-height: 1.55;
}

.dsbot-topbar {
  flex-shrink: 0;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: calc(var(--dsh-frame-top-clearance, 0px) + 12px) 24px 12px;
  border-bottom: 1px solid var(--dsw-alias-border-l3, rgba(128, 128, 128, 0.18));
  background: var(--dsw-alias-bg-base);
}

:global([data-windows-titlebar]) .dsbot-topbar {
  padding-top: 12px;
}

.dsbot-topbar-left {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.dsbot-brand-title {
  margin: 0;
  font-size: 17px;
  font-weight: 600;
  letter-spacing: -0.01em;
  color: var(--dsw-alias-label-primary);
}

.dsbot-nav-tabs {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 3px;
  border-radius: 10px;
  background: var(--dsw-alias-bg-layer-1, rgba(128, 128, 128, 0.08));
  border: 1px solid var(--dsw-alias-border-l3, rgba(128, 128, 128, 0.14));
}

.dsbot-tab-btn {
  appearance: none;
  border: 1px solid transparent;
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  padding: 5px 14px;
  border-radius: 7px;
  font: inherit;
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  transition: background 120ms ease, color 120ms ease;
}

.dsbot-tab-btn:hover {
  color: var(--dsw-alias-label-primary);
}

.dsbot-tab-btn[data-active='true'] {
  background: var(--dsw-alias-bg-base);
  color: var(--dsw-alias-label-primary);
  border-color: var(--dsw-alias-border-l2, rgba(128, 128, 128, 0.22));
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.05);
}

.dsbot-topbar-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

.dsbot-banner-error {
  flex-shrink: 0;
  margin: 10px 24px 0;
  padding: 9px 14px;
  border-radius: 10px;
  border: 1px solid color-mix(in srgb, var(--dsw-alias-state-error-primary, #e5484d) 35%, transparent);
  background: color-mix(in srgb, var(--dsw-alias-state-error-primary, #e5484d) 10%, transparent);
  color: var(--dsw-alias-state-error-primary, #e5484d);
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
}

/* ===== 1. 全屏沉浸式 Bot 对话工作台 ===== */
.dsbot-chat-workspace {
  flex: 1;
  min-height: 0;
  overflow: hidden;
  display: grid;
  grid-template-columns: 272px minmax(0, 1fr);
  grid-template-rows: minmax(0, 1fr);
}

@media (max-width: 820px) {
  .dsbot-chat-workspace {
    grid-template-columns: 1fr;
    grid-template-rows: auto minmax(0, 1fr);
  }
}

.dsbot-chat-sidebar {
  border-right: 1px solid var(--dsw-alias-border-l3, rgba(128, 128, 128, 0.16));
  background: var(--dsw-alias-bg-layer-1, rgba(128, 128, 128, 0.025));
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-height: 0;
  overflow-y: auto;
  scrollbar-gutter: stable;
}

.dsbot-chat-group-label {
  font-size: 11px;
  font-weight: 600;
  color: var(--dsw-alias-label-tertiary);
  padding: 8px 8px 2px;
  text-transform: uppercase;
  letter-spacing: 0.04em;
}

.dsbot-chat-contact {
  display: flex;
  flex-direction: column;
  gap: 3px;
  text-align: left;
  padding: 9px 10px;
  border-radius: 10px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--dsw-alias-label-primary);
  cursor: pointer;
  font: inherit;
}

.dsbot-chat-contact:hover {
  background: var(--dsw-alias-interactive-bg-hover, rgba(128, 128, 128, 0.08));
}

.dsbot-chat-contact[data-selected='true'] {
  background: var(--dsw-alias-bg-base);
  border-color: var(--dsw-alias-state-business-primary, #4d6bfe);
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.06);
}

.dsbot-chat-main {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  height: 100%;
  overflow: hidden;
  background: var(--dsw-alias-bg-base);
}

.dsbot-chat-header {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  padding: 12px 24px;
  border-bottom: 1px solid var(--dsw-alias-border-l3, rgba(128, 128, 128, 0.14));
}

/* Visible, mouse-draggable scrollbars across all plugin scroll regions */
.dsbot-page {
  --dsh-scrollbar-width: 10px;
  --dsh-scrollbar-thumb: rgba(128, 128, 128, 0.36);
  --dsh-scrollbar-thumb-hover: rgba(128, 128, 128, 0.62);
}

.dsbot-chat-stream::-webkit-scrollbar,
.dsbot-chat-sidebar::-webkit-scrollbar,
.dsbot-scroll::-webkit-scrollbar,
.dsbot-timeline::-webkit-scrollbar,
.dsbot-summary-box::-webkit-scrollbar {
  width: 10px;
  height: 10px;
}

.dsbot-chat-stream::-webkit-scrollbar-track,
.dsbot-chat-sidebar::-webkit-scrollbar-track,
.dsbot-scroll::-webkit-scrollbar-track,
.dsbot-timeline::-webkit-scrollbar-track,
.dsbot-summary-box::-webkit-scrollbar-track {
  background: rgba(128, 128, 128, 0.06);
  border-radius: 999px;
}

.dsbot-chat-stream::-webkit-scrollbar-thumb,
.dsbot-chat-sidebar::-webkit-scrollbar-thumb,
.dsbot-scroll::-webkit-scrollbar-thumb,
.dsbot-timeline::-webkit-scrollbar-thumb,
.dsbot-summary-box::-webkit-scrollbar-thumb {
  background: rgba(128, 128, 128, 0.38);
  border-radius: 999px;
  border: 2px solid transparent;
  background-clip: content-box;
}

.dsbot-chat-stream::-webkit-scrollbar-thumb:hover,
.dsbot-chat-sidebar::-webkit-scrollbar-thumb:hover,
.dsbot-scroll::-webkit-scrollbar-thumb:hover,
.dsbot-timeline::-webkit-scrollbar-thumb:hover,
.dsbot-summary-box::-webkit-scrollbar-thumb:hover {
  background: rgba(128, 128, 128, 0.65);
  border: 2px solid transparent;
  background-clip: content-box;
}

.dsbot-chat-stream-wrap {
  position: relative;
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
}

.dsbot-chat-stream {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  overflow-x: hidden;
  scrollbar-gutter: stable;
  padding: 20px 24px 36px;
}

.dsbot-scroll-bottom-btn {
  position: absolute;
  right: 22px;
  bottom: 14px;
  z-index: 12;
  width: 34px;
  height: 34px;
  border-radius: 999px;
  border: 1px solid var(--dsw-alias-border-l2, rgba(128, 128, 128, 0.28));
  background: var(--dsw-alias-bg-base, #fff);
  color: var(--dsw-alias-label-primary);
  box-shadow: 0 3px 10px rgba(0, 0, 0, 0.14);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: transform 120ms ease, background 120ms ease;
}

.dsbot-scroll-bottom-btn:hover {
  transform: translateY(-1px);
  background: var(--dsw-alias-interactive-bg-hover, rgba(128, 128, 128, 0.12));
}

.dsbot-live-progress-banner {
  margin-bottom: 12px;
  padding: 12px 14px;
  border-radius: 12px;
  border: 1px solid color-mix(in srgb, var(--dsw-alias-state-business-primary, #4d6bfe) 36%, transparent);
  background: color-mix(in srgb, var(--dsw-alias-state-business-primary, #4d6bfe) 7%, var(--dsw-alias-bg-base));
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.dsbot-live-steps {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 6px;
}

.dsbot-step-chip {
  font-size: 11px;
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--dsw-alias-bg-layer-1, rgba(128, 128, 128, 0.1));
  border: 1px solid var(--dsw-alias-border-l3, rgba(128, 128, 128, 0.2));
  color: var(--dsw-alias-label-secondary);
}

.dsbot-chat-column {
  width: 100%;
  max-width: 100%;
  margin: 0;
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.dsbot-msg-user-row {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 4px;
}

.dsbot-msg-bot-row {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 6px;
}

.dsbot-msg-meta {
  font-size: 11px;
  color: var(--dsw-alias-label-tertiary);
  display: flex;
  align-items: center;
  gap: 6px;
}

.dsbot-msg-bot-card {
  width: 100%;
  box-sizing: border-box;
  padding: 12px 16px;
  border-radius: 12px;
  background: var(--dsw-alias-bg-layer-1, rgba(128, 128, 128, 0.04));
  border: 1px solid var(--dsw-alias-border-l3, rgba(128, 128, 128, 0.16));
  color: var(--dsw-alias-label-primary);
}

.dsbot-chat-empty-hero {
  padding: 40px 16px 24px;
  text-align: center;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
}

.dsbot-quick-prompts {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 8px;
  margin-top: 8px;
}

.dsbot-quick-chip {
  appearance: none;
  border: 1px solid var(--dsw-alias-border-l2, rgba(128, 128, 128, 0.24));
  background: var(--dsw-alias-bg-layer-1, rgba(128, 128, 128, 0.04));
  color: var(--dsw-alias-label-primary);
  padding: 7px 12px;
  border-radius: 999px;
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}

.dsbot-quick-chip:hover {
  border-color: var(--dsw-alias-state-business-primary, #4d6bfe);
}

.dsbot-chat-composer-wrap {
  flex-shrink: 0;
  padding: 12px 24px 18px;
  border-top: 1px solid var(--dsw-alias-border-l3, rgba(128, 128, 128, 0.14));
  background: var(--dsw-alias-bg-base);
}

.dsbot-chat-composer-box {
  width: 100%;
  max-width: 100%;
  margin: 0;
  box-sizing: border-box;
  border: 1px solid var(--dsw-alias-border-l2, rgba(128, 128, 128, 0.26));
  border-radius: 14px;
  padding: 10px 12px;
  background: var(--dsw-alias-bg-layer-1, rgba(128, 128, 128, 0.03));
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.dsbot-chat-composer-box:focus-within {
  border-color: var(--dsw-alias-state-business-primary, #4d6bfe);
}

.dsbot-chat-input {
  width: 100%;
  box-sizing: border-box;
  border: none;
  background: transparent;
  color: var(--dsw-alias-label-primary);
  font: inherit;
  font-size: 14px;
  line-height: 1.55;
  resize: none;
  min-height: 52px;
  max-height: 180px;
  outline: none;
}

.dsbot-chat-composer-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}

/* ===== 2. 调度全景 & 名册滚动容器 ===== */
.dsbot-scroll-wrap {
  position: relative;
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.dsbot-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  overflow-x: hidden;
  scrollbar-gutter: stable;
}

.dsbot-container {
  max-width: 1120px;
  margin: 0 auto;
  padding: 20px clamp(20px, 3.5vw, 36px) 48px;
  display: flex;
  flex-direction: column;
  gap: 18px;
}

.dsbot-hierarchy-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
}

@media (max-width: 900px) {
  .dsbot-hierarchy-grid {
    grid-template-columns: 1fr;
  }
}

.dsbot-tier-card {
  border: 1px solid var(--dsw-alias-border-l2, rgba(128, 128, 128, 0.22));
  background: var(--dsw-alias-bg-layer-1, rgba(128, 128, 128, 0.04));
  border-radius: 12px;
  padding: 14px 16px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.dsbot-tier-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.dsbot-tier-label {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-weight: 600;
  font-size: 14px;
}

.dsbot-tier-desc {
  font-size: 12px;
  color: var(--dsw-alias-label-secondary);
  margin: 0;
}

.dsbot-tier-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  align-items: center;
  margin-top: auto;
  font-size: 12px;
  color: var(--dsw-alias-label-tertiary);
}

.dsbot-composer {
  border: 1px solid var(--dsw-alias-border-l2, rgba(128, 128, 128, 0.22));
  background: var(--dsw-alias-bg-layer-1, rgba(128, 128, 128, 0.03));
  border-radius: 14px;
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.dsbot-composer-row {
  display: flex;
  gap: 10px;
  flex-wrap: wrap;
  align-items: center;
}

.dsbot-textarea {
  width: 100%;
  box-sizing: border-box;
  min-height: 68px;
  resize: vertical;
  padding: 10px 12px;
  border-radius: 10px;
  border: 1px solid var(--dsw-alias-border-l2, rgba(128, 128, 128, 0.25));
  background: var(--dsw-alias-bg-base);
  color: var(--dsw-alias-label-primary);
  font: inherit;
  outline: none;
}

.dsbot-textarea:focus,
.dsbot-input:focus,
.dsbot-select:focus {
  border-color: var(--dsw-alias-state-business-primary, #4d6bfe);
}

.dsbot-input,
.dsbot-select {
  box-sizing: border-box;
  height: 34px;
  padding: 0 10px;
  border-radius: 8px;
  border: 1px solid var(--dsw-alias-border-l2, rgba(128, 128, 128, 0.25));
  background: var(--dsw-alias-bg-base);
  color: var(--dsw-alias-label-primary);
  font: inherit;
  outline: none;
}

.dsbot-split {
  display: grid;
  grid-template-columns: minmax(0, 1.45fr) minmax(300px, 1fr);
  gap: 16px;
  align-items: start;
}

@media (max-width: 960px) {
  .dsbot-split {
    grid-template-columns: 1fr;
  }
}

.dsbot-panel {
  border: 1px solid var(--dsw-alias-border-l2, rgba(128, 128, 128, 0.2));
  background: var(--dsw-alias-bg-layer-1, rgba(128, 128, 128, 0.03));
  border-radius: 12px;
  padding: 14px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.dsbot-panel-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.dsbot-panel-title {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
}

.dsbot-run-pills {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}

.dsbot-run-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 5px 10px;
  border-radius: 999px;
  border: 1px solid var(--dsw-alias-border-l2, rgba(128, 128, 128, 0.24));
  background: var(--dsw-alias-bg-base);
  color: var(--dsw-alias-label-secondary);
  font-size: 12px;
  cursor: pointer;
  max-width: 240px;
}

.dsbot-run-pill[data-selected='true'] {
  border-color: var(--dsw-alias-state-business-primary, #4d6bfe);
  color: var(--dsw-alias-label-primary);
  font-weight: 500;
}

.dsbot-run-pill-text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dsbot-task-card {
  border: 1px solid var(--dsw-alias-border-l3, rgba(128, 128, 128, 0.18));
  background: var(--dsw-alias-bg-base);
  border-radius: 10px;
  padding: 12px 14px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.dsbot-task-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}

.dsbot-task-title {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-weight: 600;
  font-size: 13px;
}

.dsbot-route-badge {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 3px 8px;
  border-radius: 6px;
  background: var(--dsw-alias-bg-layer-1, rgba(128, 128, 128, 0.08));
  font-size: 12px;
  color: var(--dsw-alias-label-secondary);
}

.dsbot-reason {
  font-size: 12px;
  color: var(--dsw-alias-label-secondary);
  margin: 0;
}

.dsbot-summary-box {
  font-size: 12px;
  white-space: pre-wrap;
  word-break: break-word;
  padding: 8px 10px;
  border-radius: 8px;
  background: var(--dsw-alias-bg-layer-1, rgba(128, 128, 128, 0.05));
  border: 1px solid var(--dsw-alias-border-l3, rgba(128, 128, 128, 0.14));
  max-height: 180px;
  overflow: auto;
}

.dsbot-task-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.dsbot-timeline {
  display: flex;
  flex-direction: column;
  gap: 8px;
  max-height: 520px;
  overflow: auto;
}

.dsbot-event-item {
  border-left: 2px solid var(--dsw-alias-border-l2, rgba(128, 128, 128, 0.3));
  padding: 4px 0 4px 10px;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.dsbot-event-meta {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 11px;
  color: var(--dsw-alias-label-tertiary);
}

.dsbot-event-msg {
  font-size: 12px;
  color: var(--dsw-alias-label-primary);
}

.dsbot-roster-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));
  gap: 12px;
}

.dsbot-bot-card {
  border: 1px solid var(--dsw-alias-border-l2, rgba(128, 128, 128, 0.22));
  background: var(--dsw-alias-bg-layer-1, rgba(128, 128, 128, 0.03));
  border-radius: 12px;
  padding: 14px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.dsbot-cap-list {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}

.dsbot-field {
  display: flex;
  flex-direction: column;
  gap: 5px;
  margin-bottom: 12px;
}

.dsbot-field-label {
  font-size: 12px;
  font-weight: 500;
  color: var(--dsw-alias-label-secondary);
}

.dsbot-empty {
  padding: 24px 12px;
  text-align: center;
  color: var(--dsw-alias-label-tertiary);
  font-size: 13px;
}
`;
