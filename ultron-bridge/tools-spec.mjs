// Shared tool definitions for Ultron (used by both ultron-mcp.mjs and Cloud LLM function calling)

export const BRIDGE_TOOLS = [
  {
    name: 'phone_call',
    description: 'Control phone calls: answer an incoming call, hang up the active call, or dial a number. FAST — use immediately when the boss says answer/hang up/call.',
    parameters: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['answer', 'hangup', 'dial'],
          description: 'answer = pick up incoming call, hangup = end active call, dial = call a number.',
        },
        number: { type: 'string', description: 'Phone number for action=dial (with country code, e.g. +14155552671).' },
      },
      required: ['action'],
    },
  },
  {
    name: 'phone_message',
    description: 'Send messages FAST: WhatsApp (opens chat with text pre-filled, then taps Send) or SMS. The boss hates slow work — execute immediately.',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['whatsapp', 'sms'], description: 'Messaging app to use.' },
        number: { type: 'string', description: 'Recipient phone number with country code.' },
        text: { type: 'string', description: 'Message body to send.' },
      },
      required: ['action', 'number', 'text'],
    },
  },
  {
    name: 'phone_notifications',
    description: 'Read or dismiss Android notifications. Use to check what the phone is showing without looking.',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['list', 'dismiss'], description: 'list = read notifications, dismiss = clear one.' },
        id: { type: 'string', description: 'Notification id for dismiss.' },
      },
      required: ['action'],
    },
  },
  {
    name: 'phone_voice',
    description: 'Jarvis-style voice: speech-to-text (listen) or text-to-speech (speak).',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['listen', 'speak'], description: 'listen = transcribe voice, speak = say text aloud.' },
        text: { type: 'string', description: 'Text for speak.' },
        rate: { type: 'number', description: 'TTS rate 0.5-2.0.' },
      },
      required: ['action'],
    },
  },
  {
    name: 'phone_apps',
    description: 'Open an app or list installed apps on the phone.',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['open', 'list'], description: 'open = launch app by package name, list = show installed packages.' },
        package: { type: 'string', description: 'Package name for action=open, e.g. com.whatsapp.' },
        query: { type: 'string', description: 'Filter for action=list.' },
      },
      required: ['action'],
    },
  },
  {
    name: 'phone_telemetry',
    description: 'Read live Android phone diagnostics: battery level/temperature/current, RAM, storage, CPU load, uptime, Wi-Fi state, and audio volumes.',
    parameters: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: 'phone_hardware',
    description: 'Control Android hardware and Termux:API features: flashlight (torch_on/torch_off), vibration, TTS speech, screen brightness, audio volume, clipboard, Wi-Fi scan, GPS location, open URL, toast, or Termux notification.',
    parameters: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: [
            'torch_on',
            'torch_off',
            'vibrate',
            'tts_speak',
            'tts_stop',
            'brightness',
            'set_volume',
            'clipboard_get',
            'clipboard_set',
            'wifi_scan',
            'location',
            'open_url',
            'toast',
            'termux_notify',
          ],
          description: 'Hardware action to perform.',
        },
        text: { type: 'string', description: 'Text for tts_speak, clipboard_set, toast, or termux_notify body.' },
        title: { type: 'string', description: 'Title for termux_notify.' },
        duration_ms: { type: 'integer', description: 'Vibration duration in ms (50-5000).' },
        level: { type: 'integer', description: 'Screen brightness 0-255 (or -1 for auto).' },
        stream: {
          type: 'string',
          enum: ['call', 'system', 'ring', 'music', 'alarm', 'notification'],
          description: 'Audio stream for set_volume.',
        },
        volume: { type: 'integer', description: 'Volume integer for set_volume.' },
        rate: { type: 'number', description: 'TTS speech rate (0.5-2.0).' },
        pitch: { type: 'number', description: 'TTS speech pitch (0.5-2.0).' },
        url: { type: 'string', description: 'URL for open_url.' },
      },
      required: ['action'],
    },
  },
  {
    name: 'phone_shell',
    description: 'Execute a bash command inside Termux on the phone (python3, node, git, system inspection, scripts, file ops).',
    parameters: {
      type: 'object',
      properties: {
        command: { type: 'string', description: 'Bash command line to execute.' },
        cwd: { type: 'string', description: 'Optional working directory (defaults to $HOME).' },
        timeout_ms: { type: 'integer', description: 'Timeout in milliseconds (default 15000, max 60000).' },
      },
      required: ['command'],
    },
  },
  {
    name: 'ultron_memory',
    description: 'Persist, search, list, or delete long-term memories about the user, preferences, projects, and decisions.',
    parameters: {
      type: 'object',
      properties: {
        op: {
          type: 'string',
          enum: ['save', 'search', 'list', 'delete'],
          description: 'Memory operation.',
        },
        key: { type: 'string', description: 'Short identifier/topic key for save.' },
        category: { type: 'string', description: 'Category such as preference, project, fact, system.' },
        content: { type: 'string', description: 'Detailed memory content to save.' },
        importance: { type: 'integer', description: '1-10 priority weight (default 6).' },
        pinned: { type: 'boolean', description: 'Pin memory to always include in context.' },
        query: { type: 'string', description: 'Search text for op=search.' },
        id: { type: 'integer', description: 'Memory ID for op=delete.' },
      },
      required: ['op'],
    },
  },
  {
    name: 'ultron_routine',
    description: 'Create, list, toggle, delete, or immediately run scheduled Termux automation routines.',
    parameters: {
      type: 'object',
      properties: {
        op: {
          type: 'string',
          enum: ['list', 'create', 'toggle', 'delete', 'run'],
        },
        id: { type: 'integer', description: 'Routine ID for toggle, delete, run.' },
        name: { type: 'string', description: 'Human name for the routine.' },
        command: { type: 'string', description: 'Shell command to execute on schedule.' },
        interval_minutes: { type: 'integer', description: 'Run interval in minutes (minimum 1).' },
        enabled: { type: 'boolean', description: 'Whether the routine is active.' },
      },
      required: ['op'],
    },
  },
];

export const CLIENT_TOOLS = [
  {
    name: 'antigem_notes',
    description: 'Read, create, update, or delete AntiGem Notes and To-Do lists (via notes_mcp). Tools: notes_list, notes_get, notes_create, notes_update, notes_delete, notes_todo_add_items, notes_todo_set_item, notes_todo_remove_item, notes_todo_bulk.',
    parameters: {
      type: 'object',
      properties: {
        tool: {
          type: 'string',
          enum: [
            'notes_list',
            'notes_get',
            'notes_create',
            'notes_update',
            'notes_delete',
            'notes_todo_add_items',
            'notes_todo_set_item',
            'notes_todo_remove_item',
            'notes_todo_bulk',
          ],
        },
        args: { type: 'object', description: 'Arguments passed directly to the notes_mcp tool.' },
      },
      required: ['tool'],
    },
  },
  {
    name: 'antigem_theme',
    description: 'Inspect, apply, switch light/dark mode, or create custom AntiGem color themes (via theme_mcp). Tools: theme_list, theme_get, theme_apply, theme_set_mode, theme_create, theme_update, theme_duplicate, theme_wallpapers, theme_tokens.',
    parameters: {
      type: 'object',
      properties: {
        tool: {
          type: 'string',
          enum: [
            'theme_list',
            'theme_get',
            'theme_apply',
            'theme_set_mode',
            'theme_create',
            'theme_update',
            'theme_duplicate',
            'theme_wallpapers',
            'theme_tokens',
          ],
        },
        args: { type: 'object', description: 'Arguments passed directly to theme_mcp.' },
      },
      required: ['tool'],
    },
  },
  {
    name: 'antigem_browser',
    description: 'Control AntiGem in-app browser tabs (via browser_mcp): list tabs, open URL, read page text, read accessibility tree, find elements, evaluate JS.',
    parameters: {
      type: 'object',
      properties: {
        tool: {
          type: 'string',
          enum: [
            'browser_list_tabs',
            'browser_open_url',
            'browser_switch_tab',
            'browser_close_tab',
            'browser_get_page_text',
            'browser_read_page',
            'browser_find',
            'browser_eval_js',
            'browser_form_input',
            'browser_computer',
          ],
        },
        args: { type: 'object', description: 'Arguments passed directly to browser_mcp.' },
      },
      required: ['tool'],
    },
  },
  {
    name: 'antigem_flow',
    description: 'Access Google Flow AI image and video generation (via extension_google-flow). Tools: flow_status, flow_list_models, flow_list_projects, flow_create_project, flow_open_project, flow_generate_image, flow_generate_video, flow_get_job, flow_list_media, flow_get_last_media.',
    parameters: {
      type: 'object',
      properties: {
        tool: {
          type: 'string',
          enum: [
            'flow_status',
            'flow_list_models',
            'flow_list_projects',
            'flow_create_project',
            'flow_open_project',
            'flow_generate_image',
            'flow_generate_video',
            'flow_get_job',
            'flow_list_media',
            'flow_get_last_media',
          ],
        },
        args: { type: 'object', description: 'Arguments passed directly to extension_google-flow.' },
      },
      required: ['tool'],
    },
  },
  {
    name: 'antigem_terminal',
    description: 'List, create, read, or send commands to AntiGem UI terminal tabs (via terminal_mcp).',
    parameters: {
      type: 'object',
      properties: {
        tool: {
          type: 'string',
          enum: [
            'terminal_list_sessions',
            'terminal_create_session',
            'terminal_send_command',
            'terminal_read_output',
            'terminal_kill_process',
          ],
        },
        args: { type: 'object', description: 'Arguments passed directly to terminal_mcp.' },
      },
      required: ['tool'],
    },
  },
  {
    name: 'antigem_notify',
    description: 'Post Android notifications or schedule native reminders that persist across reboots (via AntiGem.notify).',
    parameters: {
      type: 'object',
      properties: {
        op: {
          type: 'string',
          enum: ['show', 'schedule', 'list', 'cancel', 'dismiss'],
        },
        options: {
          type: 'object',
          description: 'Options for AntiGem.notify (id, title, body, delay, at, repeat, color, actions, priority).',
        },
      },
      required: ['op'],
    },
  },
  {
    name: 'antigem_files',
    description: 'Inspect or write files inside Ultron mini app data or granted phone folders (via AntiGem.fs).',
    parameters: {
      type: 'object',
      properties: {
        op: {
          type: 'string',
          enum: ['folders', 'list', 'read', 'write', 'stat'],
        },
        path: { type: 'string', description: 'Path such as data/notes.txt or /sdcard/Download.' },
        content: { type: 'string', description: 'UTF-8 content for op=write.' },
      },
      required: ['op'],
    },
  },
];

export const ALL_TOOLS = [...BRIDGE_TOOLS, ...CLIENT_TOOLS];
