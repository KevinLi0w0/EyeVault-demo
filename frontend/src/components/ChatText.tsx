function renderInline(text: string) {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, index) => {
    if (part.startsWith('**') && part.endsWith('**')) {
      return <strong key={index}>{part.slice(2, -2)}</strong>
    }
    return <span key={index}>{part}</span>
  })
}

export function ChatText({ text }: { text: string }) {
  return (
    <div className="chat-text">
      {text.split('\n').map((line, index) => {
        const trimmed = line.trim()
        if (!trimmed) return <div key={index} style={{ height: 7 }} />
        const heading = trimmed.match(/^#{1,4}\s+(.*)$/)
        if (heading) {
          return (
            <div key={index} style={{ fontWeight: 700, marginTop: index ? 5 : 0 }}>
              {renderInline(heading[1])}
            </div>
          )
        }
        const bullet = trimmed.match(/^[-*]\s+(.*)$/)
        if (bullet) {
          return (
            <div key={index} style={{ paddingLeft: 12, textIndent: -8 }}>
              · {renderInline(bullet[1])}
            </div>
          )
        }
        return <div key={index}>{renderInline(line)}</div>
      })}
    </div>
  )
}