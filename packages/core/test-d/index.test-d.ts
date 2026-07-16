import { expectType } from 'tsd';
import { corePlaceholder } from '../src/index.js';

expectType<string>(corePlaceholder());
