import { type QuizState } from "../../../src/handlers/quizState.interfaces.ts";
import { REST } from "@discordjs/rest";
import { MockQuizQuestionStorage } from "./mockQuizQuestionStorage.ts";
import { QuizManagerBase } from "../../../src/handlers/quizManagerBase.ts";
import { GuildQuizConfigStorage } from "../../../src/util/guildQuizConfigStorage.ts";
import type { AnswerEvent } from "../../../src/handlers/answerEvent.interfaces.ts";
import type { LiveStatus } from "../../../src/handlers/quizProgress.ts";
import type { PlayerCorrection } from "../../../src/handlers/playerCorrection.ts";
import { defaultQuizConfig } from "../../../shared/quizConfig.interfaces.ts";

export class MockQuizManager extends QuizManagerBase {
  public async runQuiz(_quiz: QuizState): Promise<void> {}

  public async stopQuiz(_guildId: string, _channelId: string): Promise<void> {}

  public async isQuizRunning(_guildId: string, _channelId: string): Promise<boolean> {
    return false;
  }

  public async nextQuizQuestion(_guildId: string, _channelId: string): Promise<void> {}

  public async skipRound(_guildId: string, _channelId: string): Promise<void> {}

  public async extendTime(_guildId: string, _channelId: string, _seconds: number): Promise<void> {}

  public async pauseQuiz(_guildId: string, _channelId: string): Promise<void> {}

  public async resumeQuiz(_guildId: string, _channelId: string): Promise<void> {}

  public async raiseAnswer(_guildId: string, _channelId: string, _event: AnswerEvent): Promise<boolean> {
    return true;
  }

  public async getLiveStatus(_guildId: string, _channelId: string): Promise<LiveStatus | undefined> {
    return undefined;
  }

  public async correctPlayer(_guildId: string, _channelId: string, _correction: PlayerCorrection): Promise<boolean> {
    return false;
  }

  constructor() {
    const mockConfigStorage = {
      getEffectiveConfig: async () => ({ ...defaultQuizConfig }),
    } as unknown as GuildQuizConfigStorage;
    super(new REST(), new MockQuizQuestionStorage(), mockConfigStorage);
  }
}
