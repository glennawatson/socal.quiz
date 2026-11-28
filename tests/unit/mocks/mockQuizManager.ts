import { QuizState } from "@src/handlers/quizState.interfaces.js";
import { REST } from "@discordjs/rest";
import { MockQuizQuestionStorage } from "./mockQuizQuestionStorage.js";
import { QuizManagerBase } from "@src/handlers/quizManagerBase.js";
import { GuildQuizConfigStorage } from "@src/util/guildQuizConfigStorage.js";
import type { AnswerEvent } from "@src/handlers/answerEvent.interfaces.js";
import type { LiveStatus } from "@src/handlers/quizProgress.js";
import { defaultQuizConfig } from "../../../shared/quizConfig.interfaces.js";

export class MockQuizManager extends QuizManagerBase {
  public async runQuiz(_quiz: QuizState): Promise<void> {}

  public async stopQuiz(_guildId: string, _channelId: string): Promise<void> {}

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

  constructor() {
    const mockConfigStorage = {
      getEffectiveConfig: async () => ({ ...defaultQuizConfig }),
    } as unknown as GuildQuizConfigStorage;
    super(new REST(), new MockQuizQuestionStorage(), mockConfigStorage);
  }
}
