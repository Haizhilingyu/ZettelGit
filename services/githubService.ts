import { GitHubConfig, Note, NoteMetadata } from '../types';

const BASE_URL = 'https://api.github.com';

export const parseFrontmatter = (content: string): { metadata: NoteMetadata; body: string } => {
  const match = content.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
  if (!match) {
    // Fallback if no frontmatter
    return {
      metadata: { title: 'Untitled', tags: [], date: new Date().toISOString() },
      body: content,
    };
  }

  const frontmatterRaw = match[1];
  const body = match[2];

  const titleMatch = frontmatterRaw.match(/title:\s*(.*)/);
  const tagsMatch = frontmatterRaw.match(/tags:\s*\[(.*)\]/);
  const dateMatch = frontmatterRaw.match(/date:\s*(.*)/);

  const title = titleMatch ? titleMatch[1].trim() : 'Untitled';
  const tags = tagsMatch
    ? tagsMatch[1].split(',').map((t) => t.trim().replace(/['"]/g, ''))
    : [];
  const date = dateMatch ? dateMatch[1].trim() : new Date().toISOString();

  return {
    metadata: { title, tags, date },
    body,
  };
};

export const createFrontmatter = (metadata: NoteMetadata, body: string): string => {
  return `---
title: ${metadata.title}
date: ${metadata.date}
tags: [${metadata.tags.map((t) => `"${t}"`).join(', ')}]
---
${body}`;
};

export class GitHubService {
  private config: GitHubConfig;

  constructor(config: GitHubConfig) {
    this.config = config;
  }

  private get headers() {
    return {
      Authorization: `token ${this.config.token}`,
      Accept: 'application/vnd.github.v3+json',
      'Content-Type': 'application/json',
    };
  }

  async validateToken(): Promise<boolean> {
    try {
      const res = await fetch(`${BASE_URL}/user`, { headers: this.headers });
      return res.ok;
    } catch {
      return false;
    }
  }

  async listFiles(): Promise<any[]> {
    const url = `${BASE_URL}/repos/${this.config.owner}/${this.config.repo}/contents/${this.config.path}`;
    const res = await fetch(url, { headers: this.headers });
    if (!res.ok) throw new Error('Failed to list files');
    return await res.json();
  }

  async getFileContent(path: string): Promise<{ content: string; sha: string }> {
    const url = `${BASE_URL}/repos/${this.config.owner}/${this.config.repo}/contents/${path}`;
    const res = await fetch(url, { headers: this.headers });
    if (!res.ok) throw new Error('Failed to get file');
    const data = await res.json();
    // Decode Base64 (handle unicode characters properly)
    const content = new TextDecoder().decode(
      Uint8Array.from(atob(data.content), (c) => c.charCodeAt(0))
    );
    return { content, sha: data.sha };
  }

  async saveFile(path: string, content: string, sha?: string, message = 'Update note'): Promise<any> {
    const url = `${BASE_URL}/repos/${this.config.owner}/${this.config.repo}/contents/${path}`;
    
    // Encode to Base64 (handle unicode)
    const encoder = new TextEncoder();
    const bytes = encoder.encode(content);
    let binary = '';
    for (let i = 0; i < bytes.byteLength; i++) {
        binary += String.fromCharCode(bytes[i]);
    }
    const contentBase64 = btoa(binary);

    const body: any = {
      message,
      content: contentBase64,
    };
    if (sha) body.sha = sha;

    const res = await fetch(url, {
      method: 'PUT',
      headers: this.headers,
      body: JSON.stringify(body),
    });
    
    if (!res.ok) {
        const err = await res.json();
        throw new Error(err.message || 'Failed to save file');
    }
    return await res.json();
  }

  async uploadImage(file: File): Promise<{ url: string; path: string }> {
    const reader = new FileReader();
    return new Promise((resolve, reject) => {
      reader.onload = async () => {
        try {
          const contentBase64 = (reader.result as string).split(',')[1];
          const filename = `${Date.now()}-${file.name.replace(/\s/g, '-')}`;
          const path = `assets/${filename}`;
          const url = `${BASE_URL}/repos/${this.config.owner}/${this.config.repo}/contents/${path}`;

          const res = await fetch(url, {
            method: 'PUT',
            headers: this.headers,
            body: JSON.stringify({
              message: `Upload image ${filename}`,
              content: contentBase64,
            }),
          });

          if (!res.ok) throw new Error('Failed to upload image');
          const data = await res.json();
          // Construct raw URL for the image
          const rawUrl = `https://raw.githubusercontent.com/${this.config.owner}/${this.config.repo}/main/${path}`;
          resolve({ url: rawUrl, path });
        } catch (e) {
          reject(e);
        }
      };
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }

  async deleteFile(path: string, sha: string): Promise<void> {
      const url = `${BASE_URL}/repos/${this.config.owner}/${this.config.repo}/contents/${path}`;
      const res = await fetch(url, {
          method: 'DELETE',
          headers: this.headers,
          body: JSON.stringify({
              message: `Delete ${path}`,
              sha
          })
      });
      if(!res.ok) throw new Error("Failed to delete file");
  }
}
