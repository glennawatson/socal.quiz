import { QuizManagerBase } from "./quizManagerBase.ts";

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
    // Promise.try turns a factory that throws into a rejected promise, as callers expect from an async method.
    return Promise.try(() => {
      let manager = this.quizManagers.get(guildId);
      if (!manager) {
        manager = this.quizFactory();
        this.quizManagers.set(guildId, manager);
      }
      return manager;
    });
  }
}
