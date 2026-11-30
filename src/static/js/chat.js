// Chat Interface JavaScript
class ChatInterface {
  constructor() {
    this.socket = io();
    this.messagesDiv = document.getElementById('messages');
    this.messageInput = document.getElementById('messageInput');
    this.sendButton = document.getElementById('sendButton');
    this.sourcesContent = document.getElementById('sourcesContent');
    this.promptSelect = document.getElementById('promptSelect');
    this.sampleButtons = document.querySelectorAll('.sample-question');

    this.initializeEventListeners();
    this.initializeSocketHandlers();
    this.loadPrompts();
    this.initializeSourcesPanel();

    // Focus input on load
    this.messageInput.focus();
  }

  // Search Sources panel: closed by default on phones (tap header to open),
  // always open on desktop
  initializeSourcesPanel() {
    const panel = document.getElementById('sourcesPanel');
    if (!panel) return;
    const mobile = window.matchMedia('(max-width: 768px)');
    panel.open = !mobile.matches;
    // On desktop the header is not a toggle
    panel.querySelector('summary').addEventListener('click', e => {
      if (!mobile.matches) e.preventDefault();
    });
    // Crossing the breakpoint (rotate / resize) resets to that size's default
    mobile.addEventListener('change', e => {
      panel.open = !e.matches;
    });
  }

  initializeEventListeners() {
    // Send button click
    this.sendButton.addEventListener('click', () => this.sendMessage());

    // Enter key press
    this.messageInput.addEventListener('keypress', e => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        this.sendMessage();
      }
    });

    // Input validation
    this.messageInput.addEventListener('input', () => {
      this.sendButton.disabled = !this.messageInput.value.trim();
    });

    // Sample questions: put the text in the input and send it
    this.sampleButtons.forEach(button => {
      button.addEventListener('click', () => {
        if (this.sendButton.classList.contains('loading')) return;
        this.messageInput.value = button.textContent.trim();
        this.sendMessage();
      });
    });

    // Remember the chosen answer prompt in this browser
    this.promptSelect.addEventListener('change', () => {
      this.storeSet('chat.promptId', this.promptSelect.value);
    });
  }

  // Fill the answer-prompt selector from the server. On failure it stays
  // hidden and messages go without prompt_id (the server's default is used).
  async loadPrompts() {
    try {
      const response = await fetch('/api/prompts');
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const { prompts, default: defaultId } = await response.json();

      this.promptSelect.replaceChildren(
        ...prompts.map(p => {
          const option = document.createElement('option');
          option.value = p.id;
          option.textContent = p.title;
          return option;
        })
      );
      const saved = this.storeGet('chat.promptId');
      const known = id => prompts.some(p => p.id === id);
      this.promptSelect.value = known(saved) ? saved : defaultId;
      this.promptSelect.hidden = prompts.length === 0;
    } catch (error) {
      console.warn('Could not load prompts; using the server default:', error);
      this.promptSelect.hidden = true;
    }
  }

  // localStorage can be unavailable (private mode, blocked storage)
  storeGet(key) {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  }

  storeSet(key, value) {
    try {
      window.localStorage.setItem(key, value);
    } catch {
      /* not remembered; the selection still applies to this page */
    }
  }

  initializeSocketHandlers() {
    this.socket.on('connect', () => {
      console.log('Connected to chat server');
      this.updateConnectionStatus(true);
    });

    this.socket.on('disconnect', () => {
      console.log('Disconnected from chat server');
      this.updateConnectionStatus(false);
    });

    this.socket.on('chat_response', data => {
      this.handleChatResponse(data);
    });

    this.socket.on('chat_error', data => {
      this.handleChatError(data);
    });

    this.socket.on('status', data => {
      console.log('Server status:', data.message);
    });
  }

  updateConnectionStatus(connected) {
    const header = document.querySelector('.header p');
    if (connected) {
      header.textContent =
        'Ask questions about past conversations - AI will search and provide context-aware answers';
      header.style.opacity = '0.9';
    } else {
      header.textContent = 'Connection lost - Please refresh the page';
      header.style.opacity = '0.7';
    }
  }

  addMessage(content, isUser = false, timestamp = null, tokens = null, related = null) {
    const messageDiv = document.createElement('div');
    messageDiv.className = `message ${isUser ? 'user-message' : 'ai-message'}`;

    let html = `<strong>${isUser ? 'You' : 'AI Assistant'}:</strong> ${this.formatMessage(
      content
    )}`;

    if (timestamp) {
      html += `<span class="timestamp">${this.formatTime(timestamp)}</span>`;
    }

    if (tokens) {
      html += `<span class="tokens">Tokens: ${tokens}</span>`;
    }

    if (related && related.length > 0) {
      // Collapsible list: closed by default on phones, open on desktop
      const isMobile = window.matchMedia('(max-width: 768px)').matches;
      html += `<details class="related-videos"${isMobile ? '' : ' open'}>`;
      html += `<summary>Related videos (${related.length})</summary>`;
      related.forEach(item => {
        // Server sends {video_id, title, url}; fall back to a raw file_name
        // string for backward compatibility with older server responses.
        const url =
          item.url || `https://www.youtube.com/watch?v=${item.replace(/(_transcription)?\.json$/, '')}`;
        const label = item.title || url;
        html += `<a href="${url}" class="related-item" target="_blank" rel="noopener">${this.escapeHtml(
          label
        )}</a><br>`;
      });
      html += `</details>`;
    }

    messageDiv.innerHTML = html;
    this.messagesDiv.appendChild(messageDiv);
    this.scrollToBottom();
  }

  formatMessage(content) {
    // Basic formatting for message content
    return content
      .replace(/\n/g, '<br>')
      .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
      .replace(/\*(.*?)\*/g, '<em>$1</em>');
  }

  formatTime(timestamp) {
    return new Date(timestamp).toLocaleTimeString('ja-JP', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  }

  updateSources(sources) {
    if (!sources || sources.length === 0) {
      this.sourcesContent.innerHTML = `
                <p style="color: #888; font-style: italic;">
                    検索結果がありませんでした。
                </p>
            `;
      return;
    }

    let html = '';
    sources.forEach((source, index) => {
      const scoreClass = source.score > 0.8 ? 'high' : source.score > 0.6 ? 'medium' : 'low';

      html += `
                <div class="source-item" data-index="${index}">
                    <div class="source-meta">
                        <div>
                            <span class="speaker-badge">${this.escapeHtml(source.speaker)}</span>
                            <span class="score-badge">${source.score.toFixed(3)}</span>
                        </div>
                        <div style="font-size: 10px; color: #999;">
                            ${
                              source.timestamp
                                ? this.formatTimestamp(source.timestamp)
                                : 'No timestamp'
                            }
                        </div>
                    </div>
                    <div class="source-text">${this.escapeHtml(source.text)}</div>
                </div>
            `;
    });

    this.sourcesContent.innerHTML = html;

    // Add click handlers for source items
    this.sourcesContent.querySelectorAll('.source-item').forEach(item => {
      item.addEventListener('click', () => {
        item.style.background = '#e3f2fd';
        setTimeout(() => {
          item.style.background = '#f8f9fa';
        }, 200);
      });
    });
  }

  formatTimestamp(timestamp) {
    try {
      return new Date(timestamp).toLocaleString('ja-JP', {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch (e) {
      return timestamp;
    }
  }

  escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
  }

  sendMessage() {
    const message = this.messageInput.value.trim();
    if (!message) return;

    // Add user message to UI
    this.addMessage(message, true);

    // Clear input and update UI state
    this.messageInput.value = '';
    this.setLoadingState(true);

    // Send to server
    const payload = {
      query: message,
      timestamp: new Date().toISOString(),
    };
    if (!this.promptSelect.hidden && this.promptSelect.value) {
      payload.prompt_id = this.promptSelect.value;
    }
    this.socket.emit('chat_message', payload);
  }

  setLoadingState(loading) {
    this.sendButton.disabled = loading;
    this.sendButton.textContent = loading ? 'Thinking...' : 'Send';
    this.messageInput.disabled = loading;
    this.sampleButtons.forEach(button => (button.disabled = loading));

    if (loading) {
      this.sendButton.classList.add('loading');
      this.showTypingIndicator();
    } else {
      this.sendButton.classList.remove('loading');
      this.hideTypingIndicator();
      this.messageInput.focus();
    }
  }

  showTypingIndicator() {
    const typingDiv = document.createElement('div');
    typingDiv.id = 'typing-indicator';
    typingDiv.className = 'message ai-message';
    typingDiv.innerHTML = '<strong>AI Assistant:</strong> <em>考えています...</em>';
    typingDiv.style.opacity = '0.7';

    this.messagesDiv.appendChild(typingDiv);
    this.scrollToBottom();
  }

  hideTypingIndicator() {
    const typingIndicator = document.getElementById('typing-indicator');
    if (typingIndicator) {
      typingIndicator.remove();
    }
  }

  handleChatResponse(data) {
    this.hideTypingIndicator();
    this.addMessage(data.answer, false, data.timestamp, data.tokens_used, data.related_videos);
    this.updateSources(data.sources);
    this.setLoadingState(false);

    // Log response for debugging
    console.log('Chat response received:', {
      query: data.query,
      sourcesCount: data.sources?.length || 0,
      tokensUsed: data.tokens_used,
    });
  }

  handleChatError(data) {
    this.hideTypingIndicator();
    this.addMessage(`エラーが発生しました: ${data.error}`, false);
    this.setLoadingState(false);

    console.error('Chat error:', data.error);
  }

  scrollToBottom() {
    this.messagesDiv.scrollTop = this.messagesDiv.scrollHeight;
  }

  // Public methods for external access
  clearChat() {
    this.messagesDiv.innerHTML = `
            <div class="message ai-message">
                <strong>AI Assistant:</strong> こんにちは！過去の会話を検索して質問にお答えします。何でもお聞きください。
            </div>
        `;
    this.sourcesContent.innerHTML = `
            <p style="color: #888; font-style: italic;">
                質問すると、関連する会話の検索結果がここに表示されます。
            </p>
        `;
  }

  exportChatHistory() {
    const messages = Array.from(this.messagesDiv.querySelectorAll('.message')).map(msg => {
      return {
        content: msg.textContent,
        timestamp: new Date().toISOString(),
        type: msg.classList.contains('user-message') ? 'user' : 'ai',
      };
    });

    const blob = new Blob([JSON.stringify(messages, null, 2)], {
      type: 'application/json',
    });

    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `chat-history-${new Date().toISOString().split('T')[0]}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }
}

// Initialize chat interface when DOM is loaded
document.addEventListener('DOMContentLoaded', () => {
  window.chatInterface = new ChatInterface();

  // Add keyboard shortcuts
  document.addEventListener('keydown', e => {
    // Ctrl+L to clear chat
    if (e.ctrlKey && e.key === 'l') {
      e.preventDefault();
      window.chatInterface.clearChat();
    }

    // Ctrl+E to export chat history
    if (e.ctrlKey && e.key === 'e') {
      e.preventDefault();
      window.chatInterface.exportChatHistory();
    }
  });
});

// Export for external use
window.ChatInterface = ChatInterface;
