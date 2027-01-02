import { ToastContainer } from '@/app/components/Toast';
import { ConfirmModal } from '@/app/components/ConfirmModal';
import { PromptModal } from '@/app/components/PromptModal';
import { ImageCropModal } from '@/app/components/ImageCropModal';
import { CreateRoomModal, InviteModal, RoomSettings } from '@/app/features/room';
import { EmojiPicker, ReportMessageModal } from '@/app/features/timeline';
import { NewDmModal } from '@/app/features/dm/NewDmModal';
import { VerificationBanner, EmojiVerificationModal } from '@/app/features/device';
import {
  RecoveryKeyModal,
  EnterRecoveryKeyModal,
  CrossSigningUiaModal,
} from '@/app/features/keybackup';
import { ContextMenu } from '@/app/features/contextMenu/ContextMenu';
import { SpaceSettings, CreateSpaceModal } from '@/app/features/space';
import { LinkTooltip } from '@/app/components/Tooltip';
import { UserProfilePopup } from '@/app/features/profile';
import { Settings } from '@/app/features/settings';
import { RoomSwitcher } from '@/app/features/roomSwitcher/RoomSwitcher';
import { GlobalSearch } from '@/app/features/globalSearch';
import { WhatsNewModal } from '@/app/features/whatsNew';
import { DesktopSourcePicker } from '@/app/features/calls/desktopPicker/DesktopSourcePicker';
import { ExploreModal } from '@/app/features/explore';
import { RoomPreviewModal } from '@/app/features/roomPreview';
import { GetAppsModal } from '@/app/features/getApps';
import { ChatExportModal } from '@/app/features/chatExport/ChatExportModal';
import { CustomStatusDialog } from '@/app/features/status/CustomStatusDialog';

export function GlobalModals() {
  return (
    <>
      <ToastContainer />
      <ConfirmModal />
      <PromptModal />
      <ImageCropModal />
      <CustomStatusDialog />
      <Settings />
      <CreateRoomModal />
      <InviteModal />
      <NewDmModal />
      <SpaceSettings />
      <CreateSpaceModal />
      <RoomSettings />
      <EmojiPicker />
      <ReportMessageModal />
      <VerificationBanner />
      <WhatsNewModal />
      <DesktopSourcePicker />
      <EmojiVerificationModal />
      <RecoveryKeyModal />
      <EnterRecoveryKeyModal />
      <CrossSigningUiaModal />
      <ContextMenu />
      <LinkTooltip />
      <UserProfilePopup />
      <RoomSwitcher />
      <GlobalSearch />
      <ExploreModal />
      <RoomPreviewModal />
      <GetAppsModal />
      <ChatExportModal />
    </>
  );
}
