import type { ProficiencyLevel } from './types.js';
import { utcDay } from './utils/dailyLimit.js';

// Speaking topics for people relearning a language. Each topic asks about their life in the
// language and works whether they grew up with it or studied it at school. Every topic has a
// version for each stage, with 2 or 3 follow-up questions.

export interface StagePrompt {
  prompt: string;
  followUps: readonly string[];
}

export interface Topic {
  id: string;
  title: string;
  stages: Record<ProficiencyLevel, StagePrompt>;
}

export const TOPICS = [
  {
    id: 'food',
    title: 'Food',
    stages: {
      Fragments: {
        prompt: 'Name a food or dish you ate in this language. Say every word you remember for it.',
        followUps: ['What was in it?', 'Was it sweet, salty or spicy?'],
      },
      Understanding: {
        prompt: 'Tell me about a dish you used to eat. Who made it, and when did you have it?',
        followUps: ['What does it taste like?', 'Can you still find it or make it today?'],
      },
      Rusty: {
        prompt: 'Describe a meal you remember from the time you spoke this language every day.',
        followUps: ['How was it made, step by step?', 'Who was at the table?', 'What would you change if you made it now?'],
      },
    },
  },
  {
    id: 'place',
    title: 'A place',
    stages: {
      Fragments: {
        prompt: 'Name a place where you heard or spoke this language. A house, a town, a classroom or a shop all count.',
        followUps: ['Was it big or small?', 'What colors do you remember?'],
      },
      Understanding: {
        prompt: 'Describe a place where you used this language a lot.',
        followUps: ['What could you see and hear there?', 'Who else was there?'],
      },
      Rusty: {
        prompt: 'Take me on a walk through a place where you used this language.',
        followUps: ['What has changed there since then?', 'What would you do first if you went back?', 'Which sounds or smells do you remember?'],
      },
    },
  },
  {
    id: 'phrases',
    title: 'Words that stuck',
    stages: {
      Fragments: {
        prompt: 'Say a word or phrase you never forgot in this language.',
        followUps: ['Who used to say it?', 'What does it mean?'],
      },
      Understanding: {
        prompt: 'Tell me about a saying, nickname or phrase you remember. When did people use it?',
        followUps: ['How would you explain it to a friend?', 'Is there an English phrase like it?'],
      },
      Rusty: {
        prompt: 'Share a few phrases you heard all the time back then, and explain when each one was used.',
        followUps: ['Which one is the hardest to translate?', 'Do you still say any of them?', 'Which one makes you laugh?'],
      },
    },
  },
  {
    id: 'normal-day',
    title: 'A normal day',
    stages: {
      Fragments: {
        prompt: 'Say a few things you did on a normal day back when you used this language. Morning, food, school or work.',
        followUps: ['What time did you wake up?', 'What did you eat?'],
      },
      Understanding: {
        prompt: 'Walk me through a normal day from the time you used this language most.',
        followUps: ['What was the best part of the day?', 'Who did you talk to?'],
      },
      Rusty: {
        prompt: 'Describe a normal day back then, from morning to night, in as much detail as you can.',
        followUps: ['How is a normal day different for you now?', 'What did you look forward to?', 'What did you not enjoy?'],
      },
    },
  },
  {
    id: 'music',
    title: 'Music',
    stages: {
      Fragments: {
        prompt: 'Name a song, singer or kind of music you remember in this language.',
        followUps: ['Was it fast or slow?', 'Where did you hear it?'],
      },
      Understanding: {
        prompt: 'Tell me about a song or artist you remember in this language.',
        followUps: ['When did you listen to it?', 'Do you remember any of the words?'],
      },
      Rusty: {
        prompt: 'Talk about music in your life when you used this language. What played at home, in the car or at parties?',
        followUps: ['Which song brings back a memory?', 'Do you still listen to it?', 'Would you share it with someone new?'],
      },
    },
  },
  {
    id: 'celebrations',
    title: 'Celebrations',
    stages: {
      Fragments: {
        prompt: 'Name a holiday or celebration you remember in this language.',
        followUps: ['What did people eat?', 'What did people wear?'],
      },
      Understanding: {
        prompt: 'Describe a holiday, birthday or celebration you remember in this language.',
        followUps: ['Who came?', 'What was your favorite part?'],
      },
      Rusty: {
        prompt: 'Tell the story of one celebration you remember well, from the preparations to the end of the night.',
        followUps: ['What traditions were part of it?', 'How would you celebrate it today?', 'What went wrong or made everyone laugh?'],
      },
    },
  },
  {
    id: 'why-back',
    title: 'Why you want it back',
    stages: {
      Fragments: {
        prompt: 'Why do you want this language back? A few words are enough.',
        followUps: ['Who do you want to talk to?', 'Where do you want to use it?'],
      },
      Understanding: {
        prompt: 'Tell me why you want this language back now.',
        followUps: ['Who would you talk to first?', 'What made you start again?'],
      },
      Rusty: {
        prompt: 'Explain what getting this language back would mean to you.',
        followUps: ['What conversation do you want to be able to have?', 'What did you miss most while it faded?', 'How will you know it is back?'],
      },
    },
  },
  {
    id: 'people',
    title: 'Someone you spoke it with',
    stages: {
      Fragments: {
        prompt: 'Name someone you spoke this language with. Say who they are to you.',
        followUps: ['What did they look like?', 'What did they like?'],
      },
      Understanding: {
        prompt: 'Tell me about a person you used to speak this language with.',
        followUps: ['What did you talk about?', 'How did they sound when they spoke?'],
      },
      Rusty: {
        prompt: 'Describe someone you spoke this language with and a conversation with them you remember.',
        followUps: ['What would you tell them now?', 'Which of their words do you still use?', 'How did they make you feel?'],
      },
    },
  },
  {
    id: 'stories',
    title: 'Shows and stories',
    stages: {
      Fragments: {
        prompt: 'Name a show, movie, book or story you remember in this language.',
        followUps: ['Who was in it?', 'Was it funny or sad?'],
      },
      Understanding: {
        prompt: 'Tell me about a show, movie or story you remember in this language.',
        followUps: ['What happened in it?', 'Who did you watch, read or hear it with?'],
      },
      Rusty: {
        prompt: 'Retell a story, show or movie you remember in this language, as if to a friend who never saw it.',
        followUps: ['Which character did you like most?', 'Would it still hold up today?', 'Is there a line you still remember?'],
      },
    },
  },
  {
    id: 'weekend',
    title: 'Weekends and free time',
    stages: {
      Fragments: {
        prompt: 'Name a few things you did for fun when you used this language.',
        followUps: ['Where did you go?', 'Who came with you?'],
      },
      Understanding: {
        prompt: 'Describe a weekend or a day off from back then.',
        followUps: ['What games or activities did you do?', 'What did you eat or drink?'],
      },
      Rusty: {
        prompt: 'Tell me about free time back then. How did you and the people around you spend a day off?',
        followUps: ['What would a perfect day off look like now?', 'What did you do that people there still do?', 'What have you not done since?'],
      },
    },
  },
] as const satisfies readonly Topic[];

export type TopicId = typeof TOPICS[number]['id'];
export const TOPIC_IDS = TOPICS.map(topic => topic.id) as [TopicId, ...TopicId[]];

/**
 * One topic per UTC day, the same for everyone, cycling through all 10 in order.
 * `skip` moves on to the following topics, for people who ask for a different one.
 */
export const topicForDay = (day = utcDay(), skip = 0): Topic => {
  const dayNumber = Math.floor(Date.parse(`${day}T00:00:00Z`) / 86_400_000);
  const index = dayNumber + skip;
  return TOPICS[((index % TOPICS.length) + TOPICS.length) % TOPICS.length];
};

export const findTopic = (id: string): Topic | undefined => TOPICS.find(topic => topic.id === id);
