// Auth / session
export const STORAGE_KEY_ACTIVE_ACCOUNT = 'wz_active_account';
export const STORAGE_KEY_ACCOUNT_PROFILE = 'wz_account_profile';

export const STORAGE_KEY_OIDC_CLIENT_ID_PREFIX = 'wz_oidc_client_id_';

// Settings
export const STORAGE_KEY_THEME_MODE = 'wz_theme_mode';
export const STORAGE_KEY_MESSAGE_LAYOUT = 'wz_message_layout';
export const STORAGE_KEY_PREFERENCES = 'wz_preferences';
export const STORAGE_KEY_KEYBINDS = 'wz_keybinds';
export const STORAGE_KEY_LANGUAGE = 'wz_language';
export const STORAGE_KEY_MIRROR_RTL = 'wz_mirror_rtl';

// Audio / video
export const STORAGE_KEY_MIC_MUTED = 'wz_mic_muted';
export const STORAGE_KEY_DEAFENED = 'wz_deafened';

// UI state
export const STORAGE_KEY_SIDEBAR_VIEW = 'wz_sidebar_view';
export const STORAGE_KEY_CURRENT_SPACE = 'wz_current_space';
export const STORAGE_KEY_LAST_ROOMS = 'wz_last_rooms';
export const STORAGE_KEY_MEMBERS_PANEL = 'wz_members_panel';
export const STORAGE_KEY_ACTIVE_NOW_OPEN = 'wz_active_now_open';
export const STORAGE_KEY_CLOSED_NAV_CATEGORIES = 'wz_closed_nav_categories';
export const STORAGE_KEY_SPACE_OVERVIEW_VIEW = 'wz_space_overview_view';
export const STORAGE_KEY_SPACE_TREE_OPEN = 'wz_space_tree_open';
export const STORAGE_KEY_PINNED_SUBSPACES = 'wz_pinned_subspaces';

// Features
export const STORAGE_KEY_RECENT_INVITES = 'wz_recent_invites';
export const STORAGE_KEY_EMOJI_FREQUENCY = 'wz_emoji_frequency';
export const STORAGE_KEY_THREAD_LAST_SEEN = 'wz_thread_last_seen';
export const STORAGE_KEY_HIDDEN_MEDIA = 'wz_hidden_media';
export const STORAGE_KEY_THREAD_VIEW = 'wz_thread_view';
export const STORAGE_KEY_THREAD_PANEL_WIDTH = 'wz_thread_panel_width';
export const STORAGE_KEY_ROOM_LIST_WIDTH = 'wz_room_list_width';
export const STORAGE_KEY_MEMBERS_PANEL_WIDTH = 'wz_members_panel_width';
export const STORAGE_KEY_WIDGETS_PANEL_WIDTH = 'wz_widgets_panel_width';
export const STORAGE_KEY_WIDGET_PERMISSIONS = 'wz_widget_permissions';
export const STORAGE_KEY_WIDGET_CONSENT = 'wz_widget_consent';
export const STORAGE_KEY_GIF_SEARCH_CONSENT = 'wz_gif_search_consent';
export const STORAGE_KEY_YOUTUBE_CONSENT = 'wz_youtube_consent';
export const STORAGE_KEY_WATCH_VOLUME = 'wz_watch_volume';
export const STORAGE_KEY_CALL_SERVER = 'wz_call_server';

// Developer
export const STORAGE_KEY_DEVELOPER_MODE = 'wz_developer_mode';
export const STORAGE_KEY_CALL_USER_AUDIO = 'wz_call_user_audio';

// Chosen microphone / speaker / camera
export const STORAGE_KEY_CALL_DEVICES = 'wz_call_devices';
export const STORAGE_KEY_CALL_VOLUMES = 'wz_call_volumes';
export const STORAGE_KEY_NOISE_FILTER = 'wz_noise_filter';
export const STORAGE_KEY_SHARE_SCREEN_AUDIO = 'wz_share_screen_audio';
export const STORAGE_KEY_SCREEN_SHARE_FPS = 'wz_screen_share_fps';
export const STORAGE_KEY_SCREEN_SHARE_QUALITY = 'wz_screen_share_quality';

// Device ID whose session verification was skipped on purpose
export const STORAGE_KEY_VERIFY_SKIPPED_DEVICE = 'wz_verify_skipped_device';

// How far this account's sign-in got through the setup page, unset once it's done
export const STORAGE_KEY_SETUP_STAGE = 'wz_setup_stage';

// Newest What's new version this account has seen on this device
export const STORAGE_KEY_WHATS_NEW_SEEN = 'wz_whats_new_seen';

// matrix.to target opened via /to#/... or a matrix: link from outside, kept across sign-in until the client is ready
export const STORAGE_KEY_PENDING_LINK = 'wz_pending_link';
export const PENDING_LINK_EVENT = 'wz-pending-link';
