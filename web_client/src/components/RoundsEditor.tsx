import type { Question, QuizRoundConfig } from "@shared/index";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

/** Props for {@link RoundsEditor}. */
interface RoundsEditorProps {
  /** The bank's questions, in bank order. */
  questions: Question[];
  /** The rounds being edited. */
  rounds: QuizRoundConfig[];
  /** Called with the new rounds after every change. */
  onChange: (rounds: QuizRoundConfig[]) => void;
}

/**
 * Edits a bank's rounds: each round has a name, an optional time per question, and the questions it plays.
 * With no rounds the whole bank is played as one round.
 *
 * @param props - The questions, the rounds, and the change handler.
 * @returns The rounds editor card.
 */
export function RoundsEditor({ questions, rounds, onChange }: RoundsEditorProps) {
  const update = (index: number, change: Partial<QuizRoundConfig>): void => {
    onChange(rounds.map((round, i) => (i === index ? { ...round, ...change } : round)));
  };

  const toggleQuestion = (index: number, questionId: string, included: boolean): void => {
    const round = rounds[index];
    if (!round) return;
    const selected = new Set(round.questionIds);
    if (included) {
      selected.add(questionId);
    } else {
      selected.delete(questionId);
    }
    // Keep the bank's order so the round plays questions in the order they are listed.
    update(index, { questionIds: questions.map((q) => q.questionId).filter((id) => selected.has(id)) });
  };

  const addRound = (): void => {
    onChange([...rounds, { name: `Round ${rounds.length + 1}`, questionIds: [] }]);
  };

  return (
    <Card className="mt-6">
      <CardHeader>
        <CardTitle>Rounds ({rounds.length})</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-4">
        <p className="text-sm text-muted-foreground">
          Group questions into rounds. Scores are totalled at the end of each round and for the whole
          game, and the top three are congratulated at the end. With no rounds, the whole bank is played
          as one round.
        </p>

        {rounds.map((round, index) => (
          <div key={index} className="grid gap-3 p-3 border rounded">
            <div className="flex items-end gap-3">
              <div className="grid gap-1 flex-1">
                <Label htmlFor={`round-name-${index}`}>Round {index + 1} name</Label>
                <Input
                  id={`round-name-${index}`}
                  value={round.name}
                  onChange={(e) => update(index, { name: e.target.value })}
                />
              </div>
              <div className="grid gap-1 w-48">
                <Label htmlFor={`round-time-${index}`}>Seconds per question</Label>
                <Input
                  id={`round-time-${index}`}
                  type="number"
                  min={5}
                  max={600}
                  placeholder="Each question's own"
                  value={round.questionTimeMs === undefined ? "" : round.questionTimeMs / 1000}
                  onChange={(e) =>
                    update(index, {
                      questionTimeMs: e.target.value === "" ? undefined : Number(e.target.value) * 1000,
                    })
                  }
                />
              </div>
              <Button
                size="sm"
                variant="destructive"
                onClick={() => onChange(rounds.filter((_, i) => i !== index))}
              >
                Remove
              </Button>
            </div>

            <fieldset className="grid gap-1">
              <legend className="text-sm font-medium mb-1">
                Questions ({round.questionIds.length} of {questions.length})
              </legend>
              {questions.map((question, questionIndex) => (
                <label key={question.questionId} className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={round.questionIds.includes(question.questionId)}
                    onChange={(e) => toggleQuestion(index, question.questionId, e.target.checked)}
                  />
                  <span className="text-muted-foreground w-6 text-right">{questionIndex + 1}.</span>
                  <span className="truncate">{question.question || "(empty)"}</span>
                </label>
              ))}
            </fieldset>
          </div>
        ))}

        <Button variant="outline" onClick={addRound} disabled={questions.length === 0}>
          Add Round
        </Button>
      </CardContent>
    </Card>
  );
}
