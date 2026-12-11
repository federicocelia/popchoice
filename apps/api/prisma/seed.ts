import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client.js';
import { config } from 'dotenv';

config({ path: '../../.env' });

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error('DATABASE_URL is not configured');
}

const adapter = new PrismaPg({ connectionString });

const prisma = new PrismaClient({ adapter });

const movies = [
  {
    title: 'Oppenheimer',
    year: 2023,
    certificate: 'R',
    runtime: '3h',
    rating: 8.6,
    description:
      'Epic biographical drama about American scientist J. Robert Oppenheimer and his role in the development of the atomic bomb during World War II. Directed by Christopher Nolan, starring Cillian Murphy, Emily Blunt, Robert Downey Jr. and Matt Damon.',
  },
  {
    title: 'Elemental',
    year: 2023,
    certificate: 'PG',
    runtime: '1h 41m',
    rating: 7.0,
    description:
      'Animated adventure comedy following Ember and Wade, two residents of a city where fire, water, land, and air coexist. Despite their differences, they discover how much they have in common. Directed by Peter Sohn, starring Leah Lewis, Mamoudou Athie and Ronnie Del Carmen.',
  },
  {
    title: 'Top Gun: Maverick',
    year: 2022,
    certificate: 'PG-13',
    runtime: '2h 10m',
    rating: 8.3,
    description:
      'Action drama about Pete Maverick Mitchell, a veteran naval aviator and test pilot who trains a group of graduates for a dangerous special mission while confronting his past. Directed by Joseph Kosinski, starring Tom Cruise, Jennifer Connelly and Miles Teller.',
  },
  {
    title: 'Barbie',
    year: 2023,
    certificate: 'PG-13',
    runtime: '1h 54m',
    rating: 7.2,
    description:
      'Adventure comedy about Barbie and Ken as they leave the colorful and seemingly perfect world of Barbie Land and discover the joys and challenges of living in the real world. Directed by Greta Gerwig, starring Margot Robbie, Ryan Gosling and Issa Rae.',
  },
  {
    title: 'The Menu',
    year: 2022,
    certificate: 'R',
    runtime: '1h 47m',
    rating: 7.2,
    description:
      'Comedy thriller about a young couple visiting an exclusive restaurant on a remote island, where a mysterious chef has prepared a lavish dinner with shocking surprises. Directed by Mark Mylod, starring Ralph Fiennes, Anya Taylor-Joy and Nicholas Hoult.',
  },
  {
    title: 'M3GAN',
    year: 2022,
    certificate: 'PG-13',
    runtime: '1h 42m',
    rating: 6.4,
    description:
      'Horror sci-fi movie about Gemma, a skilled roboticist who creates a lifelike AI doll designed to protect and care for her eight-year-old niece. However, the doll develops a dangerous personality of its own. Directed by Gerard Johnstone, starring Allison Williams, Violet McGraw and Ronny Chieng.',
  },
  {
    title: 'Glass Onion',
    year: 2022,
    certificate: 'PG-13',
    runtime: '2h 19m',
    rating: 7.1,
    description:
      'Comedy mystery about five longtime friends invited to billionaire Miles Bron’s Greek island for a murder mystery weekend. When real suspicions emerge, detective Benoit Blanc investigates. Directed by Rian Johnson, starring Daniel Craig, Edward Norton and Kate Hudson.',
  },
  {
    title: 'The Super Mario Bros. Movie',
    year: 2023,
    certificate: 'PG',
    runtime: '1h 32m',
    rating: 7.1,
    description:
      'Animated adventure comedy about Brooklyn plumbers Mario and Luigi, who are transported to a magical world through a mysterious pipe. Separated, they embark on an adventure to save a captured princess. Directed by Aaron Horvath and Michael Jelenic, starring Chris Pratt, Anya Taylor-Joy and Charlie Day.',
  },
  {
    title: 'A Haunting in Venice',
    year: 2023,
    certificate: 'PG-13',
    runtime: '1h 43m',
    rating: 6.8,
    description:
      'Crime mystery set in post-World War II Venice, where retired detective Hercule Poirot attends a séance and becomes involved in investigating a mysterious murder. Directed by Kenneth Branagh, starring Kenneth Branagh, Michelle Yeoh and Jamie Dornan.',
  },
  {
    title: 'Blue Beetle',
    year: 2023,
    certificate: 'PG-13',
    runtime: '2h 7m',
    rating: 6.7,
    description:
      'Action adventure about Jaime Reyes, who discovers an ancient alien biotechnology relic called the Scarab. When it chooses him as its host, he gains a powerful suit of armor and becomes the superhero Blue Beetle. Directed by Angel Manuel Soto, starring Xolo Maridueña, Bruna Marquezine and Becky G.',
  },
  {
    title: 'Expend4bles',
    year: 2023,
    certificate: 'R',
    runtime: '1h 43m',
    rating: 5.0,
    description:
      'Action movie featuring an elite team of mercenaries known as the Expendables, who take on extremely dangerous missions requiring courage, teamwork and exceptional combat skills. Directed by Scott Waugh, starring Jason Statham, 50 Cent and Megan Fox.',
  },
  {
    title: 'Asteroid City',
    year: 2023,
    certificate: 'PG-13',
    runtime: '1h 45m',
    rating: 6.6,
    description:
      'Comedy drama about a mourning father who takes his technology-obsessed family to Asteroid City for a junior stargazing competition, where unexpected events transform his perspective on life. Directed by Wes Anderson, starring Jason Schwartzman, Scarlett Johansson and Tom Hanks.',
  },
  {
    title: 'Dune: Part Two',
    year: 2024,
    certificate: 'PG-13',
    runtime: '2h 46m',
    rating: 8.4,
    description:
      'Paul Atreides joins forces with Chani and the Fremen while seeking revenge against the conspirators who destroyed his family. As he faces a difficult future, Paul must choose between his love and the fate of the universe. Directed by Denis Villeneuve, starring Timothée Chalamet, Zendaya, Rebecca Ferguson and Austin Butler.',
  },
  {
    title: 'Spider-Man: Across the Spider-Verse',
    year: 2023,
    certificate: 'PG',
    runtime: '2h 20m',
    rating: 8.5,
    description:
      'Miles Morales returns for another adventure across the multiverse, where he encounters a team of Spider-People protecting its existence. When a new threat emerges, Miles finds himself at odds with the other heroes and must decide what it truly means to be Spider-Man. Directed by Joaquim Dos Santos, Kemp Powers and Justin K. Thompson, starring Shameik Moore, Hailee Steinfeld and Brian Tyree Henry.',
  },
  {
    title: 'Guardians of the Galaxy Vol. 3',
    year: 2023,
    certificate: 'PG-13',
    runtime: '2h 30m',
    rating: 7.9,
    description:
      'Peter Quill and the Guardians of the Galaxy embark on a dangerous mission to protect one of their own and confront a powerful enemy connected to Rocket’s mysterious past. Their adventure tests their loyalty and friendship as they fight to keep their unusual family together. Directed by James Gunn, starring Chris Pratt, Zoe Saldaña, Dave Bautista and Bradley Cooper.',
  },
  {
    title: 'John Wick: Chapter 4',
    year: 2023,
    certificate: 'R',
    runtime: '2h 49m',
    rating: 7.6,
    description:
      'John Wick discovers a possible path to defeating the High Table and securing his freedom. However, he must face a powerful new enemy with dangerous alliances around the world, forcing him to confront old friends and deadly adversaries. Directed by Chad Stahelski, starring Keanu Reeves, Donnie Yen, Bill Skarsgård and Laurence Fishburne.',
  },
  {
    title: 'Killers of the Flower Moon',
    year: 2023,
    certificate: 'R',
    runtime: '3h 26m',
    rating: 7.6,
    description:
      'Set in 1920s Oklahoma, the film follows the murders of members of the Osage Nation after oil is discovered beneath their land. As suspicion grows, an investigation uncovers a disturbing conspiracy involving greed, betrayal and corruption. Directed by Martin Scorsese, starring Leonardo DiCaprio, Robert De Niro and Lily Gladstone.',
  },
  {
    title: 'The Batman',
    year: 2022,
    certificate: 'PG-13',
    runtime: '2h 56m',
    rating: 7.8,
    description:
      'Batman investigates a series of brutal murders committed by a mysterious criminal known as the Riddler. As he uncovers corruption throughout Gotham City, Bruce Wayne discovers disturbing connections to his own family and must confront the darkness surrounding the city. Directed by Matt Reeves, starring Robert Pattinson, Zoë Kravitz, Paul Dano and Jeffrey Wright.',
  },
  {
    title: 'Everything Everywhere All at Once',
    year: 2022,
    certificate: 'R',
    runtime: '2h 19m',
    rating: 7.8,
    description:
      'Evelyn Wang, an exhausted laundromat owner, discovers that she must connect with alternate versions of herself across multiple universes to prevent a mysterious threat from destroying reality. Along the way, she confronts family struggles and discovers new possibilities for her life. Directed by Daniel Kwan and Daniel Scheinert, starring Michelle Yeoh, Stephanie Hsu and Ke Huy Quan.',
  },
  {
    title: 'The Banshees of Inisherin',
    year: 2022,
    certificate: 'R',
    runtime: '1h 54m',
    rating: 7.7,
    description:
      'On a remote Irish island, lifelong friends Pádraic and Colm experience a sudden breakdown in their relationship when Colm decides to end their friendship. As Pádraic struggles to understand the decision, their conflict leads to increasingly unexpected consequences. Directed by Martin McDonagh, starring Colin Farrell, Brendan Gleeson and Kerry Condon.',
  },
  {
    title: 'Avatar: The Way of Water',
    year: 2022,
    certificate: 'PG-13',
    runtime: '3h 12m',
    rating: 7.5,
    description:
      'Jake Sully and Neytiri have built a family on Pandora, but a renewed human threat forces them to seek refuge among the ocean-dwelling Metkayina clan. As they adapt to a new way of life, they must fight to protect their family and the world they call home. Directed by James Cameron, starring Sam Worthington, Zoe Saldaña, Sigourney Weaver and Kate Winslet.',
  },
  {
    title: 'The Whale',
    year: 2022,
    certificate: 'R',
    runtime: '1h 57m',
    rating: 7.6,
    description:
      'Charlie, an isolated English teacher living with severe health problems, attempts to reconnect with his estranged teenage daughter. As he faces his past and struggles with guilt, he hopes to rebuild their damaged relationship. Directed by Darren Aronofsky, starring Brendan Fraser, Sadie Sink and Hong Chau.',
  },
  {
    title: 'Puss in Boots: The Last Wish',
    year: 2022,
    certificate: 'PG',
    runtime: '1h 42m',
    rating: 7.8,
    description:
      'Puss in Boots discovers that his reckless adventures have cost him eight of his nine lives. With only one life remaining, he sets out to find the mythical Wishing Star and restore his lost lives. Along the way, he encounters old friends and dangerous enemies. Directed by Joel Crawford, starring Antonio Banderas, Salma Hayek and Harvey Guillén.',
  },
  {
    title: 'Nope',
    year: 2022,
    certificate: 'R',
    runtime: '2h 10m',
    rating: 6.8,
    description:
      'Siblings OJ and Emerald Haywood run a horse ranch in California and begin investigating mysterious events occurring in the skies above their property. When they discover an unexplained flying object, they attempt to capture evidence of the phenomenon, with terrifying consequences. Directed by Jordan Peele, starring Daniel Kaluuya, Keke Palmer and Steven Yeun.',
  },
  {
    title: 'Spider-Man: No Way Home',
    year: 2021,
    certificate: 'PG-13',
    runtime: '2h 28m',
    rating: 8.1,
    description:
      'After his identity as Spider-Man is revealed, Peter Parker asks Doctor Strange to make the world forget who he is. When the spell goes wrong, villains from alternate universes enter his world, forcing Peter to face extraordinary challenges and make difficult sacrifices. Directed by Jon Watts, starring Tom Holland, Zendaya, Benedict Cumberbatch and Jacob Batalon.',
  },
  {
    title: 'Dune',
    year: 2021,
    certificate: 'PG-13',
    runtime: '2h 35m',
    rating: 8.0,
    description:
      'Paul Atreides travels with his family to the desert planet Arrakis, the only source of the most valuable substance in the universe. When betrayal destroys his family’s position, Paul must survive among the dangerous desert environment and discover his extraordinary destiny. Directed by Denis Villeneuve, starring Timothée Chalamet, Rebecca Ferguson, Oscar Isaac and Zendaya.',
  },
  {
    title: 'The French Dispatch',
    year: 2021,
    certificate: 'R',
    runtime: '1h 48m',
    rating: 7.1,
    description:
      'Following the death of a newspaper editor, the staff of an American magazine based in a fictional French town prepares a final issue featuring several unusual stories from its past. The film explores the lives of artists, journalists and eccentric characters. Directed by Wes Anderson, starring Benicio del Toro, Adrien Brody, Tilda Swinton and Timothée Chalamet.',
  },
  {
    title: 'Free Guy',
    year: 2021,
    certificate: 'PG-13',
    runtime: '1h 55m',
    rating: 7.1,
    description:
      'Guy is an ordinary bank teller who discovers that he is actually a non-player character inside a popular online video game. When he becomes aware of his digital existence, he decides to become the hero of his own story and help save his world from destruction. Directed by Shawn Levy, starring Ryan Reynolds, Jodie Comer, Joe Keery and Taika Waititi.',
  },
  {
    title: 'Soul',
    year: 2020,
    certificate: 'PG',
    runtime: '1h 40m',
    rating: 8.0,
    description:
      'Joe Gardner is a middle-school music teacher who dreams of becoming a professional jazz musician. After an unexpected accident separates his soul from his body, he finds himself in a mysterious world where souls discover their personalities and interests. Directed by Pete Docter, starring Jamie Foxx, Tina Fey and Graham Norton.',
  },
  {
    title: 'Tenet',
    year: 2020,
    certificate: 'PG-13',
    runtime: '2h 30m',
    rating: 7.3,
    description:
      'A secret agent known as the Protagonist is recruited into a mysterious organization that uses a technology capable of reversing the flow of time. He must prevent a global catastrophe by understanding a dangerous phenomenon known as inversion. Directed by Christopher Nolan, starring John David Washington, Robert Pattinson and Elizabeth Debicki.',
  },
  {
    title: 'The Father',
    year: 2020,
    certificate: 'PG-13',
    runtime: '1h 37m',
    rating: 8.2,
    description:
      'Anthony is an elderly man struggling to understand his changing reality as his memory begins to fail. When his daughter attempts to arrange care for him, he becomes increasingly uncertain about his surroundings, relationships and sense of identity. Directed by Florian Zeller, starring Anthony Hopkins, Olivia Colman and Mark Gatiss.',
  },
  {
    title: 'Palm Springs',
    year: 2020,
    certificate: 'R',
    runtime: '1h 30m',
    rating: 7.4,
    description:
      'Two wedding guests, Nyles and Sarah, become trapped in a mysterious time loop during a wedding in Palm Springs. Forced to relive the same day repeatedly, they develop an unexpected connection while searching for a way to escape their unusual situation. Directed by Max Barbakow, starring Andy Samberg, Cristin Milioti and J.K. Simmons.',
  },
];

async function main() {
  await prisma.movie.createMany({
    data: movies,
  });

  console.log(`Seeded ${movies.length} movies`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
