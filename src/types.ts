export type AgentId = 'antigravity' | 'codex' | 'claude-code' | 'dsh' | 'gemini';

export type MessageRole = 'system' | 'user' | 'assistant' | 'tool';

export interface ToolCall {
  id?: string;
  name: string;
  input?: unknown;
  output?: string;
  isError?: boolean;
}

export interface UnifiedMessage {
  role: MessageRole;
  content: string;
  timestamp?: string;
  reasoning?: string;
  toolCalls?: ToolCall[];
  meta?: Record<string, unknown>;
}

export interface UnifiedSession {
  sessionId: string;
  agent: AgentId;
  title: string;
  createdAt?: string;
  updatedAt?: string;
  sourcePath: string;
  formatVersion?: string;
  models?: string[];
  warnings?: string[];
  messages: UnifiedMessage[];
  meta?: Record<string, unknown>;
}

export interface SessionSummary {
  sessionId: string;
  agent: AgentId;
  title: string;
  createdAt?: string;
  updatedAt?: string;
  sourcePath: string;
  formatVersion?: string;
  workspace?: string;
  messageCount?: number;
  turnCount?: number;
  models?: string[];
}

export interface ConversationTurn {
  index: number;
  startedAt?: string;
  endedAt?: string;
  models: string[];
  preview: string;
  messages: UnifiedMessage[];
}

export interface FilterOptions {
  includeReasoning: boolean;
  includeToolCalls: boolean;
  includeSystem: boolean;
  includeInternalEvents: boolean;
}

export const DEFAULT_FILTER_OPTIONS: FilterOptions = {
  includeReasoning: true,
  includeToolCalls: true,
  includeSystem: false,
  includeInternalEvents: false,
};

export interface ProbeSampleFile {
  path: string;
  compressed: boolean;
  lineCount: number;
  eventTypes: string[];
  sampleKeysByType: Record<string, string[]>;
}

export interface ProbeResult {
  agent: AgentId;
  baseDirs: string[];
  existingDirs: string[];
  sampleFiles: ProbeSampleFile[];
  notes: string[];
}

export interface AgentParser {
  readonly id: AgentId;
  readonly displayName: string;
  readonly envVar: string;
  resolveBaseDirs(): string[];
  listSessions(): Promise<SessionSummary[]>;
  parseSession(sessionIdOrPath: string, options?: Partial<FilterOptions>): Promise<UnifiedSession>;
  probe(): Promise<ProbeResult>;
}
