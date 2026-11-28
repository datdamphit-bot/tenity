/* Bài mẫu có đủ 8 dạng câu hỏi — dùng nút "Tạo bài mẫu" trong trang quản trị */
(function (global) {
  'use strict';
  global.makeSample = function () {
    const id = (n) => 's' + n;
    return {
      id: 'bai-mau-' + Math.random().toString(36).slice(2, 6),
      title: 'Bài mẫu: Present Simple & Past Simple', titleEn: 'Sample: Present Simple & Past Simple',
      level: 'g10', published: false, order: 0,
      settings: { instant: false, shuffleOptions: false, timeLimitMin: 0 },
      notes: '<h3>📌 Nhớ nhanh / Quick review</h3><ul><li><b>Present Simple</b>: S + V(s/es) – thói quen, sự thật.</li><li><b>Past Simple</b>: S + V2/ed – hành động đã xong trong quá khứ.</li></ul><p>Em có thể xem thêm tài liệu ngữ pháp ở link Drive của cô nhé (thầy/cô dán link bằng nút “Link Drive” hoặc “Nhúng Drive”).</p>',
      questions: [
        { id: id(1), type: 'mcq', prompt: 'She ___ to school every day.', options: ['go', 'goes', 'going', 'gone'], answer: 1,
          explain: 'Chủ ngữ **She** là ngôi thứ ba số ít, thì hiện tại đơn → động từ thêm -s/-es: goes.', explainEn: 'The subject "She" is third person singular, so the verb takes -s/-es: goes.' },
        { id: id(2), type: 'pron', prompt: 'Choose the word whose underlined part is pronounced differently.', options: ['b__oo__k', 'f__oo__d', 'm__oo__n', 's__oo__n'], answer: 0,
          explain: '**book** đọc /ʊ/, còn food, moon, soon đọc /uː/.', explainEn: '"book" has /ʊ/; the others have /uː/.' },
        { id: id(3), type: 'match', prompt: 'Match the word with its meaning.', pairs: [{ l: 'happy', r: 'vui vẻ' }, { l: 'tired', r: 'mệt mỏi' }, { l: 'hungry', r: 'đói' }, { l: 'angry', r: 'tức giận' }],
          explain: 'happy = vui vẻ; tired = mệt mỏi; hungry = đói; angry = tức giận.', explainEn: 'Basic feeling adjectives.' },
        { id: id(4), type: 'fill', prompt: 'Fill in the blanks with the correct form.', text: 'My brother {{plays}} football on Sundays, but he {{doesn\'t|does not}} play tennis.', bank: 'play, plays, doesn\'t, don\'t',
          explain: '"My brother" là ngôi thứ ba số ít → plays. Phủ định: doesn\'t + V nguyên mẫu.', explainEn: 'Third person singular: plays; negative: doesn\'t + base verb.' },
        { id: id(5), type: 'cloze', passage: 'Last summer, my family [1] to Da Nang. We [2] on the beach every morning and [3] fresh seafood. It was [4] best holiday ever!',
          blanks: [
            { options: ['go', 'went', 'goes', 'going'], answer: 1, explain: '"Last summer" → quá khứ đơn: went.', explainEn: '"Last summer" signals Past Simple: went.' },
            { options: ['swim', 'swam', 'swum', 'swims'], answer: 1, explain: 'Quá khứ bất quy tắc của swim là swam.', explainEn: 'Past simple of swim is swam.' },
            { options: ['ate', 'eat', 'eaten', 'eats'], answer: 0, explain: 'Cùng mạch quá khứ: ate (eat – ate – eaten).', explainEn: 'Past simple: ate.' },
            { options: ['a', 'an', 'the', '(không cần)'], answer: 2, explain: 'So sánh nhất → dùng the: the best.', explainEn: 'Superlative takes "the".' }] },
        { id: id(6), type: 'reading', passage: 'Lan lives in Hanoi. Every morning she gets up at six o\'clock and has breakfast with her family. She goes to school by bike because her school is near her house. In the afternoon, she often plays badminton with her friends.\n\nOn Sundays, Lan helps her mother with the housework.',
          items: [
            { prompt: 'What time does Lan get up?', options: ['At five', 'At six', 'At seven', 'At eight'], answer: 1, explain: 'Đoạn văn: "gets up at six o\'clock".', explainEn: 'The text says she gets up at six.' },
            { prompt: 'How does Lan go to school?', options: ['By bus', 'On foot', 'By bike', 'By motorbike'], answer: 2, explain: '"She goes to school by bike".', explainEn: 'She goes by bike.' },
            { prompt: 'What does Lan do on Sundays?', options: ['Plays badminton', 'Helps her mother', 'Goes to school', 'Visits friends'], answer: 1, explain: '"On Sundays, Lan helps her mother with the housework".', explainEn: 'She helps her mother.' }] },
        { id: id(7), type: 'order', prompt: 'Put the words in the correct order.', parts: ['She', 'has lived', 'in Hanoi', 'since 2015.'],
          explain: 'Present Perfect + since + mốc thời gian: S + has/have + V3 + since + mốc.', explainEn: 'Present perfect + since + point in time.' },
        { id: id(8), type: 'rewrite', prompt: 'I haven\'t seen him for two years.', cue: 'last', starter: 'The last time', answers: ['The last time I saw him was two years ago.'],
          explain: 'Cấu trúc: The last time + S + V2 + was + khoảng thời gian + ago.', explainEn: 'The last time + S + V2 + was + time + ago.' },
      ],
    };
  };
})(window);
