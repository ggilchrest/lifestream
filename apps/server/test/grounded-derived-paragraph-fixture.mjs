// Authored fictional narrative; each item is independently worded.
export const pairs=[
 ['Ada entered the quiet theater.','Ada went inside the silent playhouse.'],
 ['Ada placed a basket on the stage.','Ada set a hamper upon the platform.'],
 ['A musician tuned a silver violin.','A player adjusted a silvery fiddle.'],
 ['The director opened the red curtain.','The stage manager drew back the scarlet drape.'],
 ['A dancer carried a blue ribbon.','A performer held an azure sash.'],
 ['The audience applauded the dancer.','The spectators clapped for the performer.'],
 ['Ada offered the musician a flower.','Ada gave the player a blossom.'],
 ['The musician played a gentle melody.','The player performed a soft tune.'],
 ['A painter displayed a coastal picture.','An artist exhibited a seaside image.'],
 ['The director thanked the painter.','The stage manager expressed gratitude to the artist.'],
 ['The audience stood after the melody.','The spectators rose following the tune.'],
 ['Ada retrieved the basket from the stage.','Ada collected the hamper from the platform.'],
 ['The director closed the red curtain.','The stage manager shut the scarlet drape.'],
 ['The painter stored the coastal picture.','The artist put away the seaside image.'],
 ['The musician packed the silver violin.','The player put the silvery fiddle away.'],
 ['A dancer folded the blue ribbon.','A performer doubled over the azure sash.'],
 ['The audience departed through a side door.','The spectators exited via a lateral doorway.'],
 ['Finally, Ada left the theater with the basket.','At last, Ada departed the playhouse with the hamper.']
];
export const paragraphSource=pairs.map(p=>p[0]).join('\n\n');
export const faithful=quote=>pairs.filter(p=>quote.includes(p[0])).map(p=>p[1]).join(' ');
