module.exports = async function handler(req, res) {
  return res.status(410).json({error:"Automatic registration is disabled. Use the explicit daily subscription button."});
};
