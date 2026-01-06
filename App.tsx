import React, { useState, useEffect, useMemo } from 'react';
import { createRoot } from 'react-dom/client';
import { Settings, Plus, LayoutGrid, Network, Search, Menu, LogOut, RefreshCw, FileText, Filter, Calendar, X, Copy, Trash2, Edit } from 'lucide-react';
import { Note, GitHubConfig, ViewState, Template } from './types';
import { GitHubService, parseFrontmatter } from './services/githubService';
import NoteEditor from './components/NoteEditor';
import GraphView from './components/GraphView';

const LOCAL_STORAGE_KEY_CONFIG = 'zettelgit_config';
const LOCAL_STORAGE_KEY_NOTES = 'zettelgit_notes_cache';
const LOCAL_STORAGE_KEY_TEMPLATES = 'zettelgit_templates';

const DEFAULT_TEMPLATES: Template[] = [
    {
        id: 'daily',
        name: 'Daily Note',
        content: "---\ntitle: {{date}}\ntags: [daily]\ndate: {{date}}\n---\n# Daily Log - {{date}}\n\n## Tasks\n- [ ] \n\n## Notes\n"
    },
    {
        id: 'meeting',
        name: 'Meeting',
        content: "---\ntitle: Meeting with \ntags: [meeting]\ndate: {{date}}\n---\n# Meeting Notes\n**Date:** {{date}} {{time}}\n**Attendees:** \n\n## Agenda\n\n## Action Items\n"
    }
];

const App: React.FC = () => {
  const [view, setView] = useState<ViewState>('dashboard');
  const [config, setConfig] = useState<GitHubConfig | null>(null);
  const [notes, setNotes] = useState<Note[]>([]);
  const [currentNote, setCurrentNote] = useState<Note | null>(null);
  const [editorInitialContent, setEditorInitialContent] = useState<string | undefined>(undefined);
  const [loading, setLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [syncStatus, setSyncStatus] = useState<string>('');

  // Filtering State
  const [showFilters, setShowFilters] = useState(false);
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [dateRange, setDateRange] = useState<{start: string, end: string}>({start: '', end: ''});

  // Template State
  const [templates, setTemplates] = useState<Template[]>([]);
  const [showTemplateModal, setShowTemplateModal] = useState(false);
  const [editingTemplate, setEditingTemplate] = useState<Template | null>(null);

  // Initial Load
  useEffect(() => {
    const savedConfig = localStorage.getItem(LOCAL_STORAGE_KEY_CONFIG);
    const savedNotes = localStorage.getItem(LOCAL_STORAGE_KEY_NOTES);
    const savedTemplates = localStorage.getItem(LOCAL_STORAGE_KEY_TEMPLATES);
    
    if (savedConfig) {
      setConfig(JSON.parse(savedConfig));
    } else {
      setView('settings');
    }

    if (savedNotes) {
      setNotes(JSON.parse(savedNotes));
    }

    if (savedTemplates) {
        setTemplates(JSON.parse(savedTemplates));
    } else {
        setTemplates(DEFAULT_TEMPLATES);
        localStorage.setItem(LOCAL_STORAGE_KEY_TEMPLATES, JSON.stringify(DEFAULT_TEMPLATES));
    }
  }, []);

  // Save notes to cache whenever they change
  useEffect(() => {
    if (notes.length > 0) {
      localStorage.setItem(LOCAL_STORAGE_KEY_NOTES, JSON.stringify(notes));
    }
  }, [notes]);

  // Save templates
  const saveTemplatesToStorage = (newTemplates: Template[]) => {
      setTemplates(newTemplates);
      localStorage.setItem(LOCAL_STORAGE_KEY_TEMPLATES, JSON.stringify(newTemplates));
  };

  // Extract all unique tags
  const allTags = useMemo(() => {
    const tags = new Set<string>();
    notes.forEach(note => {
      note.metadata.tags.forEach(tag => tags.add(tag));
    });
    return Array.from(tags).sort();
  }, [notes]);

  const toggleTag = (tag: string) => {
    setSelectedTags(prev => 
      prev.includes(tag) ? prev.filter(t => t !== tag) : [...prev, tag]
    );
  };

  const handleSaveConfig = async (newConfig: GitHubConfig) => {
    setLoading(true);
    const service = new GitHubService(newConfig);
    const valid = await service.validateToken();
    setLoading(false);

    if (valid) {
      setConfig(newConfig);
      localStorage.setItem(LOCAL_STORAGE_KEY_CONFIG, JSON.stringify(newConfig));
      setView('dashboard');
      syncNotes(newConfig);
    } else {
      alert('Invalid Token or connection error');
    }
  };

  const syncNotes = async (cfg: GitHubConfig = config!) => {
    if (!cfg) return;
    setLoading(true);
    setSyncStatus('Fetching file list...');
    const service = new GitHubService(cfg);

    try {
      const files = await service.listFiles();
      const markdownFiles = files.filter((f: any) => f.name.endsWith('.md'));
      
      setSyncStatus(`Found ${markdownFiles.length} notes. Syncing content...`);
      
      // Simple sync strategy: Check if we have the file with same SHA
      // If not, fetch content.
      const newNotes: Note[] = [...notes];
      const noteMap = new Map(newNotes.map(n => [n.path, n]));
      
      let updatedCount = 0;
      
      for (const file of markdownFiles) {
        const existing = noteMap.get(file.path);
        if (!existing || existing.sha !== file.sha) {
           // Need update
           const { content, sha } = await service.getFileContent(file.path);
           const { metadata, body } = parseFrontmatter(content);
           
           const note: Note = {
             id: file.name.replace('.md', ''),
             sha,
             path: file.path,
             content: content, // Store full content for editing
             metadata,
             isSynced: true
           };
           
           // Update map
           noteMap.set(file.path, note);
           updatedCount++;
           setSyncStatus(`Updated ${updatedCount} notes...`);
        }
      }
      
      // Convert map back to array and sort by date descending
      const finalNotes = Array.from(noteMap.values()).sort((a, b) => 
        new Date(b.metadata.date).getTime() - new Date(a.metadata.date).getTime()
      );

      setNotes(finalNotes);
      setSyncStatus('');
    } catch (e: any) {
      console.error(e);
      setSyncStatus(`Sync failed: ${e.message}`);
    } finally {
      setLoading(false);
    }
  };

  const handleSaveNote = (savedNote: Note) => {
    setNotes(prev => {
        const exists = prev.findIndex(n => n.id === savedNote.id);
        if (exists >= 0) {
            const copy = [...prev];
            copy[exists] = savedNote;
            return copy;
        }
        return [savedNote, ...prev];
    });
    setCurrentNote(savedNote);
  };

  const handleDeleteNote = async (note: Note) => {
      if(!config || !window.confirm("Are you sure you want to delete this note?")) return;
      
      setLoading(true);
      try {
          const service = new GitHubService(config);
          if (note.sha) {
              await service.deleteFile(note.path, note.sha);
          }
          setNotes(prev => prev.filter(n => n.id !== note.id));
          setCurrentNote(null);
          setView('dashboard');
      } catch (e) {
          alert("Failed to delete");
      } finally {
          setLoading(false);
      }
  };

  const filteredNotes = notes.filter(n => {
      // 1. Text Search
      const searchLower = searchQuery.toLowerCase();
      const matchesSearch = 
          searchQuery === '' ||
          n.metadata.title.toLowerCase().includes(searchLower) || 
          n.metadata.tags.some(t => t.toLowerCase().includes(searchLower)) ||
          n.id.toLowerCase().includes(searchLower);

      // 2. Tag Filter (AND logic: must contain all selected tags)
      const matchesTags = selectedTags.length === 0 || 
          selectedTags.every(tag => n.metadata.tags.includes(tag));

      // 3. Date Filter
      let matchesDate = true;
      const noteDate = new Date(n.metadata.date).getTime();
      
      if (dateRange.start) {
          const start = new Date(dateRange.start).setHours(0,0,0,0);
          if (noteDate < start) matchesDate = false;
      }
      
      if (dateRange.end && matchesDate) {
          const end = new Date(dateRange.end).setHours(23,59,59,999);
          if (noteDate > end) matchesDate = false;
      }

      return matchesSearch && matchesTags && matchesDate;
  });

  const handleLogout = () => {
      setConfig(null);
      localStorage.removeItem(LOCAL_STORAGE_KEY_CONFIG);
      setView('settings');
  };

  const startNewNote = (template?: Template) => {
      let content = '';
      if (template) {
          // Process placeholders
          const now = new Date();
          const dateStr = now.toISOString().split('T')[0];
          const timeStr = now.toTimeString().split(' ')[0].substring(0, 5);
          
          content = template.content
            .replace(/\{\{date\}\}/g, dateStr)
            .replace(/\{\{time\}\}/g, timeStr);
      }
      
      setEditorInitialContent(content);
      setCurrentNote(null);
      setShowTemplateModal(false);
      setView('editor');
  };

  const handleCreateTemplate = (e: React.FormEvent) => {
      e.preventDefault();
      const formData = new FormData(e.currentTarget as HTMLFormElement);
      const name = formData.get('name') as string;
      const content = formData.get('content') as string;

      const newTemplate: Template = {
          id: editingTemplate ? editingTemplate.id : Date.now().toString(),
          name,
          content
      };

      if (editingTemplate) {
          saveTemplatesToStorage(templates.map(t => t.id === newTemplate.id ? newTemplate : t));
      } else {
          saveTemplatesToStorage([...templates, newTemplate]);
      }
      setEditingTemplate(null);
  };

  // --- Views ---

  if (view === 'settings' || !config) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="bg-white p-8 rounded-2xl shadow-xl w-full max-w-md">
          <div className="flex justify-center mb-6">
             <div className="bg-blue-100 p-4 rounded-full">
                <Network className="text-blue-600 w-8 h-8" />
             </div>
          </div>
          <h1 className="text-2xl font-bold text-center text-slate-800 mb-2">ZettelGit</h1>
          <p className="text-center text-slate-500 mb-8">Connect your GitHub Digital Garden</p>
          
          <form onSubmit={(e) => {
            e.preventDefault();
            const formData = new FormData(e.currentTarget);
            handleSaveConfig({
              token: formData.get('token') as string,
              owner: formData.get('owner') as string,
              repo: formData.get('repo') as string,
              path: formData.get('path') as string || 'notes',
            });
          }} className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Personal Access Token</label>
              <input name="token" type="password" required className="w-full p-3 border border-slate-200 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none transition" placeholder="ghp_..." />
              <p className="text-xs text-slate-400 mt-1">Requires 'repo' scope.</p>
            </div>
            <div className="grid grid-cols-2 gap-4">
                <div>
                    <label className="block text-sm font-medium text-slate-700 mb-1">Owner</label>
                    <input name="owner" type="text" required className="w-full p-3 border border-slate-200 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none" placeholder="username" />
                </div>
                <div>
                    <label className="block text-sm font-medium text-slate-700 mb-1">Repo</label>
                    <input name="repo" type="text" required className="w-full p-3 border border-slate-200 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none" placeholder="my-notes" />
                </div>
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Path (Folder)</label>
              <input name="path" type="text" defaultValue="notes" className="w-full p-3 border border-slate-200 rounded-lg focus:ring-2 focus:ring-blue-500 outline-none" placeholder="notes" />
            </div>
            
            <button type="submit" disabled={loading} className="w-full bg-blue-600 text-white py-3 rounded-lg font-bold hover:bg-blue-700 transition flex justify-center items-center">
                {loading ? <RefreshCw className="animate-spin" /> : 'Connect'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  if (view === 'editor') {
    return (
        <NoteEditor 
            note={currentNote}
            initialContent={currentNote ? undefined : editorInitialContent}
            allNotes={notes} 
            gitHubService={new GitHubService(config)} 
            onSave={handleSaveNote}
            onCancel={() => setView('dashboard')}
            onNoteLinkClick={(id) => {
                const target = notes.find(n => n.id === id);
                if (target) {
                    setCurrentNote(target);
                } else {
                    alert(`Note ${id} not found.`);
                }
            }}
        />
    );
  }

  if (view === 'templates') {
      return (
          <div className="min-h-screen bg-slate-50 flex flex-col">
              <div className="bg-white border-b border-slate-200 p-4 flex items-center gap-4 sticky top-0 z-10">
                  <button onClick={() => setView('dashboard')} className="p-2 hover:bg-slate-100 rounded-full text-slate-500">
                      <X size={20} />
                  </button>
                  <h1 className="text-xl font-bold text-slate-800">Manage Templates</h1>
              </div>
              
              <div className="p-4 max-w-2xl mx-auto w-full flex-1">
                  {editingTemplate ? (
                      <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-sm">
                          <h2 className="text-lg font-bold mb-4">{editingTemplate.id ? 'Edit Template' : 'New Template'}</h2>
                          <form onSubmit={handleCreateTemplate} className="space-y-4">
                              <div>
                                  <label className="block text-sm font-medium text-slate-700 mb-1">Template Name</label>
                                  <input 
                                    name="name" 
                                    defaultValue={editingTemplate.name} 
                                    required 
                                    className="w-full p-2 border border-slate-200 rounded focus:ring-2 focus:ring-blue-500 outline-none" 
                                  />
                              </div>
                              <div>
                                  <label className="block text-sm font-medium text-slate-700 mb-1">
                                      Content <span className="text-slate-400 font-normal ml-2">Use {'{{date}}'}, {'{{time}}'} for placeholders</span>
                                  </label>
                                  <textarea 
                                    name="content" 
                                    defaultValue={editingTemplate.content} 
                                    rows={10} 
                                    className="w-full p-2 border border-slate-200 rounded focus:ring-2 focus:ring-blue-500 outline-none font-mono text-sm"
                                  />
                              </div>
                              <div className="flex gap-2 justify-end">
                                  <button type="button" onClick={() => setEditingTemplate(null)} className="px-4 py-2 text-slate-600 hover:bg-slate-100 rounded">Cancel</button>
                                  <button type="submit" className="px-4 py-2 bg-blue-600 text-white rounded hover:bg-blue-700">Save Template</button>
                              </div>
                          </form>
                      </div>
                  ) : (
                      <div className="space-y-4">
                          <button 
                            onClick={() => setEditingTemplate({id: '', name: '', content: ''})}
                            className="w-full py-3 border-2 border-dashed border-slate-300 rounded-xl text-slate-500 hover:border-blue-500 hover:text-blue-500 transition flex items-center justify-center gap-2 font-medium"
                          >
                              <Plus size={20} /> Create New Template
                          </button>
                          
                          <div className="grid gap-3">
                              {templates.map(t => (
                                  <div key={t.id} className="bg-white p-4 rounded-xl border border-slate-200 flex justify-between items-center group">
                                      <div className="flex items-center gap-3">
                                          <div className="bg-blue-50 p-2 rounded-lg text-blue-600">
                                              <Copy size={18} />
                                          </div>
                                          <div>
                                              <h3 className="font-bold text-slate-700">{t.name}</h3>
                                              <p className="text-xs text-slate-400 line-clamp-1">{t.content.substring(0, 50)}...</p>
                                          </div>
                                      </div>
                                      <div className="flex gap-2 opacity-0 group-hover:opacity-100 transition-opacity">
                                          <button onClick={() => setEditingTemplate(t)} className="p-2 text-slate-400 hover:text-blue-600 hover:bg-slate-50 rounded-full">
                                              <Edit size={16} />
                                          </button>
                                          <button 
                                            onClick={() => {
                                                if(confirm('Delete template?')) {
                                                    saveTemplatesToStorage(templates.filter(temp => temp.id !== t.id));
                                                }
                                            }}
                                            className="p-2 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-full"
                                          >
                                              <Trash2 size={16} />
                                          </button>
                                      </div>
                                  </div>
                              ))}
                          </div>
                      </div>
                  )}
              </div>
          </div>
      );
  }

  return (
    <div className="flex flex-col h-screen bg-slate-50 relative">
      {/* Template Selection Modal */}
      {showTemplateModal && (
          <div className="absolute inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-end sm:items-center justify-center p-4">
              <div className="bg-white rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-200">
                  <div className="p-4 border-b border-slate-100 flex justify-between items-center">
                      <h2 className="font-bold text-lg text-slate-800">Create New Note</h2>
                      <button onClick={() => setShowTemplateModal(false)} className="p-1 rounded-full hover:bg-slate-100 text-slate-500">
                          <X size={20} />
                      </button>
                  </div>
                  <div className="p-4 max-h-[60vh] overflow-y-auto">
                      <p className="text-sm text-slate-500 mb-4">Select a template to start with:</p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <button 
                            onClick={() => startNewNote()}
                            className="p-4 rounded-xl border border-slate-200 hover:border-blue-500 hover:bg-blue-50 text-left transition group"
                          >
                              <div className="font-bold text-slate-700 group-hover:text-blue-700">Blank Note</div>
                              <div className="text-xs text-slate-400 mt-1">Start from scratch</div>
                          </button>
                          {templates.map(t => (
                              <button 
                                key={t.id}
                                onClick={() => startNewNote(t)}
                                className="p-4 rounded-xl border border-slate-200 hover:border-blue-500 hover:bg-blue-50 text-left transition group"
                              >
                                  <div className="font-bold text-slate-700 group-hover:text-blue-700">{t.name}</div>
                                  <div className="text-xs text-slate-400 mt-1 truncate">{t.content.substring(0, 30)}...</div>
                              </button>
                          ))}
                      </div>
                  </div>
                  <div className="p-4 bg-slate-50 border-t border-slate-100 flex justify-end">
                      <button 
                        onClick={() => { setShowTemplateModal(false); setView('templates'); }}
                        className="text-sm text-blue-600 font-medium hover:underline flex items-center gap-1"
                      >
                          <Settings size={14} /> Manage Templates
                      </button>
                  </div>
              </div>
          </div>
      )}

      {/* Top Bar */}
      <div className="bg-white border-b border-slate-200 p-4 sticky top-0 z-10 flex items-center justify-between shadow-sm">
        <h1 className="text-xl font-bold text-slate-800 flex items-center gap-2">
            <Network className="text-blue-600" size={24} />
            <span className="hidden sm:inline">ZettelGit</span>
        </h1>
        
        {view === 'dashboard' && (
            <div className="flex-1 max-w-md mx-4 relative flex gap-2">
                <div className="relative flex-1">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 w-4 h-4" />
                    <input 
                        type="text" 
                        placeholder="Search notes..." 
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        className="w-full pl-10 pr-4 py-2 bg-slate-100 rounded-full text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/50"
                    />
                </div>
                <button 
                    onClick={() => setShowFilters(!showFilters)}
                    className={`p-2 rounded-full transition ${showFilters || selectedTags.length > 0 || dateRange.start || dateRange.end ? 'bg-blue-100 text-blue-600' : 'text-slate-500 hover:bg-slate-100'}`}
                    title="Filters"
                >
                    <Filter size={20} />
                </button>
            </div>
        )}

        <div className="flex gap-2">
            <button onClick={() => syncNotes()} disabled={loading} className="p-2 text-slate-600 hover:bg-slate-100 rounded-full" title="Sync">
                <RefreshCw size={20} className={loading ? "animate-spin" : ""} />
            </button>
            <button onClick={handleLogout} className="p-2 text-slate-600 hover:bg-slate-100 rounded-full" title="Logout">
                <LogOut size={20} />
            </button>
        </div>
      </div>

      {/* Main Content */}
      <div className="flex-1 overflow-hidden relative">
        {syncStatus && (
            <div className="bg-blue-50 text-blue-700 text-xs py-1 px-4 text-center absolute w-full z-20">
                {syncStatus}
            </div>
        )}

        {view === 'dashboard' && (
            <div className="h-full overflow-y-auto p-4 pb-24">
                {/* Filters Panel */}
                {showFilters && (
                    <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm mb-4 space-y-4 animate-in fade-in slide-in-from-top-2">
                        {/* Date Range */}
                        <div>
                            <label className="text-xs font-bold text-slate-500 uppercase mb-2 block flex items-center gap-1">
                                <Calendar size={12} /> Date Range
                            </label>
                            <div className="flex gap-2 items-center">
                                <input 
                                    type="date" 
                                    value={dateRange.start}
                                    onChange={(e) => setDateRange(prev => ({...prev, start: e.target.value}))}
                                    className="bg-slate-50 border border-slate-200 rounded px-2 py-1 text-sm w-full"
                                />
                                <span className="text-slate-400">-</span>
                                <input 
                                    type="date" 
                                    value={dateRange.end}
                                    onChange={(e) => setDateRange(prev => ({...prev, end: e.target.value}))}
                                    className="bg-slate-50 border border-slate-200 rounded px-2 py-1 text-sm w-full"
                                />
                            </div>
                        </div>

                        {/* Tags */}
                        <div>
                            <label className="text-xs font-bold text-slate-500 uppercase mb-2 block flex items-center gap-1">
                                <Filter size={12} /> Filter by Tags
                            </label>
                            <div className="flex flex-wrap gap-2">
                                {allTags.map(tag => (
                                    <button
                                        key={tag}
                                        onClick={() => toggleTag(tag)}
                                        className={`px-2 py-1 rounded-md text-xs border transition ${
                                            selectedTags.includes(tag) 
                                            ? 'bg-blue-100 text-blue-700 border-blue-200' 
                                            : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                                        }`}
                                    >
                                        #{tag}
                                    </button>
                                ))}
                                {allTags.length === 0 && <span className="text-slate-400 text-xs italic">No tags available</span>}
                            </div>
                        </div>
                        
                        {/* Clear Filters */}
                        {(selectedTags.length > 0 || dateRange.start || dateRange.end) && (
                            <div className="flex justify-end pt-2 border-t border-slate-100">
                                <button 
                                    onClick={() => {
                                        setSelectedTags([]);
                                        setDateRange({start: '', end: ''});
                                    }}
                                    className="text-xs text-red-500 hover:text-red-700 font-medium flex items-center gap-1"
                                >
                                    <X size={12} /> Clear Filters
                                </button>
                            </div>
                        )}
                    </div>
                )}

                {filteredNotes.length === 0 ? (
                    <div className="flex flex-col items-center justify-center h-64 text-slate-400">
                        <FileText size={48} className="mb-4 opacity-50" />
                        <p>No notes found. Create your first Zettel!</p>
                    </div>
                ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                        {filteredNotes.map(note => (
                            <div 
                                key={note.id} 
                                onClick={() => { setCurrentNote(note); setView('editor'); }}
                                className="bg-white p-5 rounded-xl border border-slate-100 shadow-sm hover:shadow-md transition cursor-pointer group"
                            >
                                <div className="flex justify-between items-start mb-2">
                                    <h3 className="font-bold text-slate-800 text-lg group-hover:text-blue-600 transition truncate pr-4">
                                        {note.metadata.title || "Untitled"}
                                    </h3>
                                    <span className="text-[10px] font-mono text-slate-400 bg-slate-50 px-1 rounded">
                                        {note.id.substring(0, 8)}
                                    </span>
                                </div>
                                <p className="text-slate-500 text-sm line-clamp-3 mb-4 h-15">
                                    {note.content.replace(/---[\s\S]*?---/, '').replace(/[#*`]/g, '').substring(0, 150)}...
                                </p>
                                <div className="flex items-center justify-between mt-auto">
                                    <div className="flex gap-1 flex-wrap">
                                        {note.metadata.tags.slice(0, 3).map(tag => (
                                            <span key={tag} className="text-xs bg-slate-100 text-slate-500 px-2 py-0.5 rounded-md">#{tag}</span>
                                        ))}
                                    </div>
                                    <span className="text-xs text-slate-300">
                                        {new Date(note.metadata.date).toLocaleDateString()}
                                    </span>
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </div>
        )}

        {view === 'graph' && (
            <GraphView 
                notes={notes} 
                onNodeClick={(id) => {
                    const note = notes.find(n => n.id === id);
                    if(note) {
                        setCurrentNote(note);
                        setView('editor');
                    }
                }} 
            />
        )}
      </div>

      {/* Floating Action Button (Mobile) or Toolbar */}
      <div className="absolute bottom-6 right-6 z-30 md:hidden">
          <button 
            onClick={() => setShowTemplateModal(true)}
            className="bg-blue-600 text-white p-4 rounded-full shadow-lg hover:bg-blue-700 transition transform hover:scale-105"
          >
              <Plus size={24} />
          </button>
      </div>

      {/* Bottom Nav (Mobile Only) */}
      <div className="md:hidden bg-white border-t border-slate-200 p-2 flex justify-around items-center sticky bottom-0 z-20">
          <button 
            onClick={() => setView('dashboard')} 
            className={`p-2 rounded-lg flex flex-col items-center gap-1 ${view === 'dashboard' ? 'text-blue-600' : 'text-slate-400'}`}
          >
              <LayoutGrid size={20} />
              <span className="text-[10px]">Notes</span>
          </button>
          <button 
            onClick={() => setView('graph')} 
            className={`p-2 rounded-lg flex flex-col items-center gap-1 ${view === 'graph' ? 'text-blue-600' : 'text-slate-400'}`}
          >
              <Network size={20} />
              <span className="text-[10px]">Graph</span>
          </button>
      </div>
      
      {/* Desktop Sidebar / Floating Controls equivalent */}
      <div className="hidden md:block absolute bottom-8 left-1/2 -translate-x-1/2 bg-white/90 backdrop-blur border border-slate-200 shadow-lg rounded-full px-6 py-3 z-30">
          <div className="flex items-center gap-8">
            <button 
                onClick={() => setView('dashboard')} 
                className={`flex items-center gap-2 ${view === 'dashboard' ? 'text-blue-600 font-medium' : 'text-slate-500 hover:text-slate-800'}`}
            >
                <LayoutGrid size={18} /> Notes
            </button>
             <button 
                onClick={() => setView('graph')} 
                className={`flex items-center gap-2 ${view === 'graph' ? 'text-blue-600 font-medium' : 'text-slate-500 hover:text-slate-800'}`}
            >
                <Network size={18} /> Graph
            </button>
            <div className="w-px h-6 bg-slate-200"></div>
            <button 
                onClick={() => setShowTemplateModal(true)}
                className="bg-blue-600 text-white px-4 py-1.5 rounded-full text-sm font-medium hover:bg-blue-700 transition flex items-center gap-2 shadow-sm"
            >
                <Plus size={16} /> New Note
            </button>
          </div>
      </div>

    </div>
  );
};

const root = createRoot(document.getElementById('root')!);
root.render(<App />);

export default App;
