import React, { useState, useEffect, useRef, useMemo } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Save, Image as ImageIcon, Eye, Edit2, X, Tag, ArrowLeft } from 'lucide-react';
import { Note, NoteMetadata } from '../types';
import { createFrontmatter, parseFrontmatter, GitHubService } from '../services/githubService';

interface NoteEditorProps {
  note: Note | null; // null means new note
  initialContent?: string; // Content from template
  allNotes: Note[];
  gitHubService: GitHubService;
  onSave: (note: Note) => void;
  onCancel: () => void;
  onNoteLinkClick: (noteId: string) => void;
}

const NoteEditor: React.FC<NoteEditorProps> = ({ note, initialContent, allNotes, gitHubService, onSave, onCancel, onNoteLinkClick }) => {
  const [content, setContent] = useState('');
  const [metadata, setMetadata] = useState<NoteMetadata>({
    title: '',
    tags: [],
    date: new Date().toISOString(),
  });
  // Default to preview if opening an existing note, edit if new
  const [isPreview, setIsPreview] = useState(!!note);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  
  // Autocomplete state
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [suggestions, setSuggestions] = useState<Note[]>([]);
  const [suggestionQuery, setSuggestionQuery] = useState('');
  
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (note) {
      const parsed = parseFrontmatter(note.content);
      setMetadata(parsed.metadata);
      setContent(parsed.body.trim());
      setIsPreview(true);
    } else if (initialContent) {
      // Load from template
      const parsed = parseFrontmatter(initialContent);
      setMetadata(parsed.metadata);
      setContent(parsed.body.trim());
      setIsPreview(false);
    } else {
        setMetadata({
            title: '',
            tags: [],
            date: new Date().toISOString().split('T')[0]
        });
        setContent('');
        setIsPreview(false);
    }
  }, [note, initialContent]);

  // Calculate Backlinks
  const backlinks = useMemo(() => {
      if (!note) return [];
      return allNotes.filter(n => 
          n.id !== note.id && 
          (n.content.includes(`[[${note.id}]]`) || n.content.includes(`[[${note.id}|`))
      );
  }, [note, allNotes]);

  // Autocomplete Logic
  useEffect(() => {
    if (showSuggestions) {
        const lowerQuery = suggestionQuery.toLowerCase();
        const matches = allNotes.filter(n => 
            n.metadata.title.toLowerCase().includes(lowerQuery) || 
            n.id.toLowerCase().includes(lowerQuery)
        ).slice(0, 5); // Show top 5
        setSuggestions(matches);
    }
  }, [showSuggestions, suggestionQuery, allNotes]);

  const handleContentChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const val = e.target.value;
    setContent(val);
    
    const selectionEnd = e.target.selectionEnd;
    const textBefore = val.substring(0, selectionEnd);
    const lastOpen = textBefore.lastIndexOf('[[');
    
    if (lastOpen !== -1) {
        const textAfterOpen = textBefore.substring(lastOpen + 2);
        // Only trigger if we are inside a potential link (no closing bracket or newline yet)
        if (!textAfterOpen.includes(']]') && !textAfterOpen.includes('\n')) {
             setShowSuggestions(true);
             setSuggestionQuery(textAfterOpen);
             return;
        }
    }
    setShowSuggestions(false);
  };

  const insertLink = (targetNote: Note) => {
      const textarea = textareaRef.current;
      if (!textarea) return;
      
      const pos = textarea.selectionEnd;
      const textBefore = content.substring(0, pos);
      const lastOpen = textBefore.lastIndexOf('[[');
      
      if (lastOpen !== -1) {
          const prefix = content.substring(0, lastOpen);
          const suffix = content.substring(pos);
          const link = `[[${targetNote.id}]]`;
          const newContent = prefix + link + suffix;
          
          setContent(newContent);
          setShowSuggestions(false);
          
          setTimeout(() => {
              textarea.focus();
              const newPos = prefix.length + link.length;
              textarea.setSelectionRange(newPos, newPos);
          }, 0);
      }
  };

  const handleSave = async () => {
    if (!metadata.title) {
        setError("Title is required");
        return;
    }
    setIsSaving(true);
    setError(null);
    try {
      const fullContent = createFrontmatter(metadata, content);
      
      // Determine ID (filename)
      let id = note?.id;
      let path = note?.path;

      if (!id) {
        // New Note: ID = Timestamp + Title (Sanitized)
        const now = new Date();
        const timestamp = now.toISOString().replace(/[-:T.]/g, '').slice(0, 12);
        const safeTitle = metadata.title.trim()
            .replace(/\s+/g, '-')
            .replace(/[^a-zA-Z0-9\-\u4e00-\u9fa5]/g, '')
            .toLowerCase();
            
        id = `${timestamp}-${safeTitle}`;
        path = `${gitHubService['config'].path}/${id}.md`;
      }
      
      const sha = note?.sha;

      const response = await gitHubService.saveFile(path!, fullContent, sha);
      
      const savedNote: Note = {
          id: id!,
          sha: response.content.sha,
          content: fullContent,
          metadata,
          path: path!,
          isSynced: true
      };
      onSave(savedNote);
    } catch (err: any) {
      setError(err.message || "Failed to save");
    } finally {
      setIsSaving(false);
    }
  };

  const handlePaste = async (e: React.ClipboardEvent) => {
    const items = e.clipboardData.items;
    for (const item of items) {
      if (item.type.indexOf('image') !== -1) {
        e.preventDefault();
        const file = item.getAsFile();
        if (file) {
          try {
            setIsSaving(true); // Show loading state
            const { url, path } = await gitHubService.uploadImage(file);
            const imageMarkdown = `\n![${file.name}](${url})\n`;
            
            // Insert at cursor
            const textarea = textareaRef.current;
            if (textarea) {
                const start = textarea.selectionStart;
                const end = textarea.selectionEnd;
                const newContent = content.substring(0, start) + imageMarkdown + content.substring(end);
                setContent(newContent);
            } else {
                setContent(prev => prev + imageMarkdown);
            }
          } catch (err) {
            setError("Failed to upload image");
          } finally {
            setIsSaving(false);
          }
        }
      }
    }
  };

  const addTag = (tag: string) => {
      const cleanTag = tag.trim();
      if(cleanTag && !metadata.tags.includes(cleanTag)){
          setMetadata(prev => ({...prev, tags: [...prev.tags, cleanTag]}));
      }
  };

  const removeTag = (tag: string) => {
      setMetadata(prev => ({...prev, tags: prev.tags.filter(t => t !== tag)}));
  };

  // Convert [[WikiLinks]] to standard Markdown links for preview
  const processContentForPreview = (text: string) => {
    return text.replace(/\[\[([^|\]]+)(\|([^\]]+))?\]\]/g, (match, id, _, alias) => {
        const label = alias || id;
        return `[${label}](?note=${id})`;
    });
  };

  return (
    <div className="flex flex-col h-full bg-white relative">
      {/* Header */}
      <div className="flex items-center justify-between p-4 border-b border-slate-200 sticky top-0 bg-white z-10">
        <button onClick={onCancel} className="p-2 text-slate-500 hover:bg-slate-100 rounded-full">
            {note ? <ArrowLeft size={20} /> : <X size={20} />}
        </button>
        <div className="flex gap-2">
            <button 
                onClick={() => setIsPreview(!isPreview)} 
                className="p-2 text-slate-600 hover:bg-slate-100 rounded-full"
                title={isPreview ? "Edit" : "Preview"}
            >
                {isPreview ? <Edit2 size={20} /> : <Eye size={20} />}
            </button>
            {!isPreview && (
                <button 
                    onClick={handleSave} 
                    disabled={isSaving}
                    className="flex items-center gap-2 bg-blue-600 text-white px-4 py-2 rounded-full font-medium hover:bg-blue-700 disabled:opacity-50"
                >
                    <Save size={18} />
                    {isSaving ? 'Saving...' : 'Save'}
                </button>
            )}
        </div>
      </div>

      {error && (
          <div className="bg-red-50 text-red-600 px-4 py-2 text-sm text-center">
              {error}
          </div>
      )}

      {/* Editor / Preview Area */}
      <div className="flex-1 overflow-hidden relative">
          {/* Metadata Controls - Only show in Edit mode */}
          {!isPreview && (
              <div className="px-4 pt-4 pb-2 space-y-3 border-b border-slate-100 mb-4 h-auto shrink-0">
                  <input 
                    type="text" 
                    placeholder="Note Title" 
                    value={metadata.title}
                    onChange={(e) => setMetadata({...metadata, title: e.target.value})}
                    className="w-full text-2xl font-bold placeholder-slate-300 border-none focus:ring-0 focus:outline-none text-slate-800"
                  />
                  
                  <div className="flex flex-wrap items-center gap-2">
                      <Tag size={16} className="text-slate-400" />
                      {metadata.tags.map(tag => (
                          <span key={tag} className="bg-slate-100 text-slate-600 text-xs px-2 py-1 rounded-md flex items-center gap-1">
                              #{tag}
                              <button onClick={() => removeTag(tag)} className="hover:text-red-500">&times;</button>
                          </span>
                      ))}
                      <input 
                        type="text"
                        placeholder="Add tag..."
                        className="text-sm bg-transparent focus:outline-none min-w-[80px]"
                        onKeyDown={(e) => {
                            if(e.key === 'Enter') {
                                addTag(e.currentTarget.value);
                                e.currentTarget.value = '';
                            }
                        }}
                      />
                  </div>
              </div>
          )}

          <div className="p-4 h-full overflow-y-auto pb-20">
            {isPreview ? (
              <div className="max-w-3xl mx-auto">
                <h1 className="text-3xl font-bold text-slate-900 mb-4">{metadata.title || "Untitled"}</h1>
                <div className="flex gap-2 mb-6">
                    {metadata.tags.map(tag => (
                        <span key={tag} className="text-xs bg-slate-100 text-slate-500 px-2 py-1 rounded-full">#{tag}</span>
                    ))}
                    <span className="text-xs text-slate-400 py-1 ml-auto">{new Date(metadata.date).toLocaleDateString()}</span>
                </div>
                
                <div className="markdown-preview prose prose-slate max-w-none">
                    <ReactMarkdown 
                        remarkPlugins={[remarkGfm]}
                        components={{
                            a: (props: any) => {
                                const href = props.href || '';
                                // Intercept ?note= links
                                if (href.startsWith('?note=')) {
                                    const targetId = href.split('=')[1];
                                    const targetNote = allNotes.find(n => n.id === targetId);
                                    return (
                                        <a 
                                            {...props} 
                                            href="#"
                                            onClick={(e) => {
                                                e.preventDefault();
                                                onNoteLinkClick(targetId);
                                            }}
                                            className={`${targetNote ? 'text-blue-600' : 'text-red-400 opacity-70'} hover:underline font-medium cursor-pointer`}
                                            title={targetNote ? targetNote.metadata.title : 'Note not found'}
                                        />
                                    );
                                }
                                return <a {...props} className="text-blue-600 underline" target="_blank" rel="noopener noreferrer" />;
                            }
                        }}
                    >
                        {processContentForPreview(content)}
                    </ReactMarkdown>
                </div>

                {/* Backlinks Section */}
                {backlinks.length > 0 && (
                    <div className="mt-12 pt-8 border-t border-slate-200">
                        <h3 className="text-sm font-bold text-slate-400 uppercase tracking-wider mb-4">Linked References</h3>
                        <div className="grid gap-3">
                            {backlinks.map(bn => (
                                <div 
                                    key={bn.id}
                                    onClick={() => onNoteLinkClick(bn.id)}
                                    className="p-3 bg-slate-50 rounded-lg border border-slate-100 hover:border-blue-200 hover:bg-blue-50 cursor-pointer transition"
                                >
                                    <div className="font-medium text-slate-700">{bn.metadata.title || bn.id}</div>
                                    <div className="text-xs text-slate-400 mt-1 line-clamp-1">
                                        {bn.content.replace(/---[\s\S]*?---/, '').replace(/[#*`\[\]]/g, '').substring(0, 100)}...
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>
                )}
              </div>
            ) : (
              <textarea
                ref={textareaRef}
                value={content}
                onChange={handleContentChange}
                onPaste={handlePaste}
                placeholder="Write something brilliant... (Paste images supported)"
                className="w-full h-full min-h-[60vh] resize-none focus:outline-none text-base leading-relaxed text-slate-700 font-mono"
              />
            )}
          </div>
          
           {/* Autocomplete Suggestions */}
           {!isPreview && showSuggestions && (
              <div className="absolute bottom-10 left-0 w-full bg-white border-t border-slate-200 shadow-[0_-4px_6px_-1px_rgba(0,0,0,0.1)] max-h-48 overflow-y-auto z-20">
                  <div className="px-3 py-2 text-xs font-semibold text-slate-400 bg-slate-50">SUGGESTED NOTES</div>
                  {suggestions.length === 0 ? (
                      <div className="p-3 text-sm text-slate-400 italic text-center">No notes found</div>
                  ) : (
                      suggestions.map(s => (
                          <button 
                              key={s.id}
                              className="w-full text-left p-3 border-b border-slate-100 hover:bg-blue-50 flex items-center justify-between transition-colors"
                              onClick={() => insertLink(s)}
                          >
                              <div className="truncate pr-4">
                                  <div className="font-medium text-slate-700 truncate">{s.metadata.title || "Untitled"}</div>
                                  <div className="text-xs text-slate-400 font-mono truncate">{s.id}</div>
                              </div>
                          </button>
                      ))
                  )}
              </div>
          )}
      </div>
      
      {/* Helper Bar */}
      {!isPreview && (
          <div className="p-2 border-t border-slate-100 bg-slate-50 flex gap-2 text-xs text-slate-500 justify-center sticky bottom-0 z-30">
              <span>Supports Markdown</span>
              <span>•</span>
              <span>Type [[ to link</span>
              <span>•</span>
              <span>Paste Images</span>
          </div>
      )}
    </div>
  );
};

export default NoteEditor;
