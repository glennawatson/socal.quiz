import { QuizManagerBase } from "./quizManagerBase.js";

export type QuizManagerFactory = () => QuizManagerBase;

/** Caches one QuizManagerBase per guild, creating instances on demand via a factory function. */
export class QuizManagerFactoryManager {
  private readonly quizManagers = new Map<string, QuizManagerBase>();
  private readonly quizFactory: QuizManagerFactory;

  /**
   * @param quizFactory - The factory function to create quiz manager instances.
   */
  constructor(quizFactory: QuizManagerFactory) {
    this.quizFactory = quizFactory;
  }

  /**
   * Returns the cached quiz manager for the guild, or creates one via the factory.
   *
   * @param guildId - The ID of the guild.
   * @returns A promise that resolves to the quiz manager for the guild.
   */
  public getQuizManager(guildId: string): Promise<QuizManagerBase> {
    let manager = this.quizManagers.get(guildId);
    if (!manager) {
      manager = this.quizFactory();
      this.quizManagers.set(guildId, manager);
    }
    // Callers await this so a manager that needs async setup can be swapped in without changing them.
    return Promise.resolve(manager);
  }
}
