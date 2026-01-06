import * as d3 from 'd3';

export interface NoteMetadata {
  title: string;
  tags: string[];
  date: string;
}

export interface Note {
  id: string; // Filename without extension
  sha?: string; // GitHub blob SHA, undefined if local new note
  content: string; // Full markdown content including frontmatter
  metadata: NoteMetadata;
  path: string; // Full path in repo
  isSynced: boolean; // Whether content is fetched
}

export interface GitHubConfig {
  token: string;
  owner: string;
  repo: string;
  path: string; // e.g., "notes"
}

export interface Link {
  source: string;
  target: string;
}

export interface Template {
  id: string;
  name: string;
  content: string; // Markdown content with placeholders like {{date}}
}

export type ViewState = 'dashboard' | 'editor' | 'graph' | 'settings' | 'templates';

export interface GraphNode extends d3.SimulationNodeDatum {
  id: string;
  title: string;
  group: number;
}

export interface GraphLink extends d3.SimulationLinkDatum<GraphNode> {
  source: string | GraphNode;
  target: string | GraphNode;
}
