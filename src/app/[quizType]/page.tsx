import { notFound } from 'next/navigation';
import { Footer } from '@/components/layout/footer';
import { Quiz } from '@/components/quiz/quiz-wrapper';
import { resolveQuizInfo } from '@/lib/types';

export default async function QuizPage({
  params,
}: {
  params: Promise<{ quizType: string }>;
}) {
  const { quizType } = await params;
  const quizInfo = resolveQuizInfo(quizType);

  if (!quizInfo) {
    notFound();
  }

  return (
    <div className="flex flex-col min-h-screen">
      <Quiz name={quizInfo.name} href={quizInfo.href} />
      <Footer />
    </div>
  );
}
