export type Term = 'first' | 'second';

export interface Student {
  id: string;
  name: string;
  age: number;
  grade: number;
  term: Term;
  createdAt: string;
  updatedAt: string;
}

export type StudentInput = Pick<Student, 'name' | 'age' | 'grade' | 'term'>;
