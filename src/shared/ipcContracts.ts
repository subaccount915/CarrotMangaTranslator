import { workShareBatchIpcContracts } from "./ipcWorkShareBatchContracts";
import { appUpdateIpcContracts } from "./ipcAppUpdateContracts";
import { chapterPageIpcContracts } from "./ipcChapterPageContracts";
import { mcpIpcContracts } from "./ipcMcpContracts";
import { chatIpcContracts } from "./ipcChatContracts";
import { claudeIpcContracts } from "./ipcClaudeContracts";
import { grokIpcContracts } from "./ipcGrokContracts";
import { environmentBackupIpcContracts } from "./ipcEnvironmentBackupContracts";
import type { IpcContract, IpcEventContract } from "./ipcContractCore";
import { pageWorkflowIpcContracts } from "./ipcPageWorkflowContracts";
import {
  importShareIpcContracts,
  libraryIpcContracts,
} from "./ipcImportLibraryContracts";
import {
  fontIpcContracts,
  settingsIpcContracts,
  textReviewIpcContracts,
  workContextIpcContracts,
} from "./ipcContextSettingsContracts";
import {
  inpaintingIpcContracts,
  jobControlIpcContracts,
  pageImageExportIpcContracts,
  translationJobIpcContracts,
} from "./ipcJobContracts";
import {
  errorReportIpcContracts,
  externalIpcContracts,
  logsIpcContracts,
  panelWindowIpcContracts,
} from "./ipcSystemContracts";
import { ipcEventContracts } from "./ipcEventContracts";
import { webImportIpcContracts } from "./ipcWebImportContracts";
import { blockLibraryIpcContracts } from "./ipcBlockLibraryContracts";
import { conditionalBatchIpcContracts } from "./ipcConditionalBatchContracts";
import { workGlossaryIpcContracts } from "./ipcWorkGlossaryContracts";
import { linkedWorkspaceIpcContracts } from "./ipcLinkedWorkspaceContracts";
import { appOperationIpcContracts } from "./ipcAppOperationContracts";

export type { IpcContract, IpcEventContract };
export {
  errorReportIpcContracts,
  blockLibraryIpcContracts,
  externalIpcContracts,
  fontIpcContracts,
  importShareIpcContracts,
  workShareBatchIpcContracts,
  inpaintingIpcContracts,
  ipcEventContracts,
  jobControlIpcContracts,
  linkedWorkspaceIpcContracts,
  libraryIpcContracts,
  logsIpcContracts,
  pageImageExportIpcContracts,
  panelWindowIpcContracts,
  settingsIpcContracts,
  textReviewIpcContracts,
  translationJobIpcContracts,
  workContextIpcContracts,
};

export const ipcInvokeContracts = {
  ...appUpdateIpcContracts,
  ...claudeIpcContracts,
  ...grokIpcContracts,
  ...chatIpcContracts,
  ...mcpIpcContracts,
  ...environmentBackupIpcContracts,
  ...pageWorkflowIpcContracts,
  ...appOperationIpcContracts,
  ...blockLibraryIpcContracts,
  ...conditionalBatchIpcContracts,
  ...importShareIpcContracts,
  ...workShareBatchIpcContracts,
  ...libraryIpcContracts,
  ...chapterPageIpcContracts,
  ...workContextIpcContracts,
  ...workGlossaryIpcContracts,
  ...textReviewIpcContracts,
  ...fontIpcContracts,
  ...settingsIpcContracts,
  ...externalIpcContracts,
  ...errorReportIpcContracts,
  ...logsIpcContracts,
  ...translationJobIpcContracts,
  ...inpaintingIpcContracts,
  ...pageImageExportIpcContracts,
  ...linkedWorkspaceIpcContracts,
  ...jobControlIpcContracts,
  ...panelWindowIpcContracts,
  ...webImportIpcContracts,
} as const;
